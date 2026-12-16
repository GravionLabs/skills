// The one reader of `.agents/config.json` (#1650): a broken config fails every gate and ends the loop with exit 64.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ConfigError,
  parseProjectConfig,
  readConfiguredBase,
  readProjectConfig,
} from '../../../skills/delivery/deliver/scripts/project-config.mts';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';

const scripts = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts');

describe('parseProjectConfig', () => {
  it('gives the defaults without a file', () => {
    expect(parseProjectConfig(undefined)).toEqual({});
  });

  it('reads a valid config', () => {
    expect(parseProjectConfig('{"deliver":{"tracker":"github","requireReady":true}}')).toEqual({
      deliver: { tracker: 'github', requireReady: true },
    });
  });

  it('keeps unknown keys', () => {
    expect(parseProjectConfig('{"deliver":{"nope":1},"other":2}')).toMatchObject({ other: 2 });
  });

  it.each([
    ['a syntax error', '{', /\.agents\/config\.json is not valid JSON/],
    ['an array', '[]', /\.agents\/config\.json is not a JSON object/],
    ['null', 'null', /is not a JSON object/],
    ['a deliver string', '{"deliver":"x"}', /deliver is not an object/],
    ['a tracker number', '{"deliver":{"tracker":1}}', /deliver\.tracker is not a string/],
    ['a base number', '{"deliver":{"base":1}}', /deliver\.base is not a string/],
    ['requireReady text', '{"deliver":{"requireReady":"yes"}}', /requireReady is not a boolean/],
    [
      'mergeProtected text',
      '{"deliver":{"mergeProtected":"yes"}}',
      /mergeProtected is not a boolean/,
    ],
    ['protectedPaths text', '{"deliver":{"protectedPaths":"a"}}', /protectedPaths is not a list/],
    ['protectedPaths 7', '{"deliver":{"protectedPaths":[7]}}', /protectedPaths is not a list/],
  ])('throws on %s and names the file', (_name, text, message) => {
    expect(() => parseProjectConfig(text)).toThrow(ConfigError);
    expect(() => parseProjectConfig(text)).toThrow(message);
  });
});

describe('readConfiguredBase (#1772)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'configured-base-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const at = (name: string, text?: string) => {
    const root = path.join(dir, name);
    mkdirSync(path.join(root, '.agents'), { recursive: true });
    if (text !== undefined) writeFileSync(path.join(root, '.agents/config.json'), text);
    return root;
  };

  it.each([
    ['no file', undefined, undefined],
    ['no deliver', '{"gate":7}', undefined],
    [
      'old keys of a wrong type',
      '{"deliver":{"base":"develop","requireReady":"yes","mergeProtected":1,"protectedPaths":"a","tracker":2}}',
      'develop',
    ],
  ])('reads %s', (name, text, base) => {
    expect(readConfiguredBase(at(name, text))).toBe(base);
  });

  it.each([
    ['broken', '{', /is not valid JSON/],
    ['deliver text', '{"deliver":"x"}', /deliver is not an object/],
    ['base number', '{"deliver":{"base":1}}', /deliver\.base is not a string/],
  ])('throws a ConfigError on %s', (name, text, message) => {
    expect(() => readConfiguredBase(at(name, text))).toThrow(ConfigError);
    expect(() => readConfiguredBase(at(name, text))).toThrow(message);
  });
});

describe('the CLIs with a broken .agents/config.json', () => {
  let dir: string;
  let repo: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'project-config-'));
    repo = path.join(dir, 'repo');
    mkdirSync(path.join(repo, '.agents'), { recursive: true });
    execFileSync('git', ['init', '-q', repo]);
    writeFileSync(path.join(repo, '.agents/config.json'), '{ "deliver": ');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads no config from a missing file', () => {
    expect(readProjectConfig(path.join(dir, 'none'))).toEqual({});
  });

  it('throws from a broken file', () => {
    expect(() => readProjectConfig(repo)).toThrow(/\.agents\/config\.json is not valid JSON/);
  });

  it.each([
    ['next-issue', ['o/r#1', '--repo', 'o/r']],
    ['merge-base', ['7', '--repo', 'o/r']],
    ['stage', ['get', '7', '--repo', 'o/r']],
    ['release-gate', ['o/r', '--milestone', 'M1']],
    ['objective-plan', ['o/r#1']],
    ['verify-verdict', ['v.json', '7', '--head', 'abc']],
  ])('%s answers fail and names the file', async (name, args) => {
    const result = await runGate(path.join(scripts, 'gates', `${name}.mts`), args, { cwd: repo });
    expect(result).toMatchObject({
      result: 'fail',
      reason: expect.stringContaining('.agents/config.json is not valid JSON'),
    });
  });

  it('step ends with usage and names the file', async () => {
    const result = await runGate(path.join(scripts, 'step.mts'), ['leaf', '7', '--run', 'r1'], {
      cwd: repo,
    });
    expect(result).toMatchObject({
      result: 'usage',
      reason: expect.stringContaining('.agents/config.json is not valid JSON'),
    });
  });

  it.each([
    ['deliver-loop-old.mts', '--feature', '1'],
    ['deliver-loop.mts', '1'],
  ])('%s ends with exit 64 and names the file', (script, ...args) => {
    const run = spawnSync(process.execPath, [path.join(scripts, script), '--dry-run', ...args], {
      cwd: repo,
      encoding: 'utf8',
    });
    expect(run.status).toBe(64);
    expect(run.stderr + run.stdout).toContain('.agents/config.json is not valid JSON');
  });
});

describe('repository rule', () => {
  it('no script of deliver but the helper parses .agents/config.json itself', () => {
    const files = [scripts, path.join(scripts, 'gates')].flatMap((folder) =>
      readdirSync(folder)
        .filter((name) => name.endsWith('.mts'))
        .map((name) => path.join(folder, name)),
    );
    const offenders = files
      .filter((file) => !/project-config\.mts$|resolve-model\.mts$/.test(file))
      .filter((file) => /JSON\.parse/.test(readFileSync(file, 'utf8')))
      .filter((file) => /agents\/config\.json/.test(readFileSync(file, 'utf8')))
      .filter((file) =>
        /readFileSync\([^)]*config\.json|fileAt\([^)]*config\.json/.test(
          readFileSync(file, 'utf8'),
        ),
      );
    expect(offenders.map((file) => path.relative(scripts, file))).toEqual([]);
  });
});
