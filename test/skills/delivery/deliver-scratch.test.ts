// deliver: the temp directory of each agent session (scratch.mts, #1298): the loop gives every session one as its
// `TMPDIR`, removes it however the session ends, and a later run removes those of a killed run. Only a directory with
// an owner record whose processes are gone is removed.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { STAGE_TIMEOUT_S } from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import { processHost } from '../../../skills/delivery/deliver/scripts/process-host.mts';
import {
  createScratch,
  scratchRoot,
  sweepScratch,
} from '../../../skills/delivery/deliver/scripts/scratch.mts';
import { fixture, lines, loop, repo, root, skill } from './deliver/run-loop';

const module = pathToFileURL(path.join(skill, 'scripts/scratch.mts')).href;
/** The id of a process that has ended. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
const left = (dir: string) => lines<{ tmp: string }>(path.join(dir, 'scratch.jsonl'));
const gone = (dir: string) => !existsSync(dir) && !existsSync(`${dir}.json`);

describe('a scratch directory', () => {
  let base: string;
  beforeAll(() => {
    base = mkdtempSync(path.join(tmpdir(), 'scratch-unit-'));
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('goes with its record and read-only content, never with what a link in it points at', () => {
    const folder = path.join(base, 'one');
    const outside = path.join(base, 'outside');
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'keep'), 'x');
    const scratch = createScratch(folder);
    expect(path.dirname(scratch.dir)).toBe(folder);
    expect(scratch.env).toEqual({
      TMPDIR: scratch.dir,
      TEMP: scratch.dir,
      TMP: scratch.dir,
      CLAUDE_CODE_TMPDIR: scratch.dir,
    });
    mkdirSync(path.join(scratch.dir, 'cache/deep'), { recursive: true });
    writeFileSync(path.join(scratch.dir, 'cache/deep/file'), 'x');
    symlinkSync(outside, path.join(scratch.dir, 'link'), 'junction');
    chmodSync(path.join(scratch.dir, 'cache'), 0o500);
    expect(scratch.remove()).toBeUndefined();
    expect(gone(scratch.dir)).toBe(true);
    expect(readFileSync(path.join(outside, 'keep'), 'utf8')).toBe('x');
  });

  it('lies below a short temp dir, so a Unix socket path fits', () => {
    const long = `/var/${'x'.repeat(70)}`;
    expect(scratchRoot(long, 'linux', '1000')).toBe(path.join('/tmp', 'dlv-1000'));
    expect(scratchRoot('/var/tmp', 'linux', '1000')).toBe(path.join('/var/tmp', 'dlv-1000'));
    expect(scratchRoot(long, 'win32', 'A B')).toBe(path.join(long, 'dlv-A_B'));
  });

  it('is swept only when its run and its session are gone on this machine', () => {
    const folder = path.join(base, 'sweep');
    const made = () => {
      const scratch = createScratch(folder);
      const record = `${scratch.dir}.json`;
      return { dir: scratch.dir, record, owner: JSON.parse(readFileSync(record, 'utf8')) };
    };
    const own = (change: Record<string, unknown>) => {
      const found = made();
      writeFileSync(found.record, JSON.stringify({ ...found.owner, ...change }));
      return found.dir;
    };
    const dead = deadPid();
    const ended = own({ pid: dead, session: dead });
    const never = own({ pid: dead });
    const kept = [
      own({}),
      own({ pid: dead, session: process.pid }),
      own({ pid: dead, host: 'another-machine' }),
      own({ pid: 0 }),
    ];
    const broken = made();
    writeFileSync(broken.record, '{');
    // no record, also with a name like ours: not provably a directory of a run
    const foreign = path.join(folder, '0123abcd');
    mkdirSync(foreign);
    expect(sweepScratch(folder)).toEqual({
      removed: expect.arrayContaining([ended, never]),
      failed: [],
    });
    expect([ended, never].every(gone)).toBe(true);
    for (const dir of [...kept, broken.dir, foreign]) expect(existsSync(dir)).toBe(true);
  });

  it('refuses a folder that is a link, and sweeps nothing through it', () => {
    const target = path.join(base, 'target');
    const linked = path.join(base, 'linked');
    const scratch = createScratch(target);
    writeFileSync(
      `${scratch.dir}.json`,
      JSON.stringify({
        ...JSON.parse(readFileSync(`${scratch.dir}.json`, 'utf8')),
        pid: deadPid(),
      }),
    );
    symlinkSync(target, linked, 'junction');
    expect(() => createScratch(linked)).toThrow('not a directory of this user');
    expect(sweepScratch(linked)).toEqual({ removed: [], failed: [] });
    expect(existsSync(scratch.dir)).toBe(true);
  });

  it('goes when the process of the run exits without ending the session', () => {
    const folder = path.join(base, 'exit');
    const run = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { createScratch } = await import(${JSON.stringify(module)});
createScratch(${JSON.stringify(folder)});
process.exit(1);`,
      ],
      { encoding: 'utf8' },
    );
    expect(run.status, run.stderr).toBe(1);
    expect(readdirSync(folder)).toEqual([]);
  });
});

fixture();

describe('the sessions of the loop', () => {
  const item = { id: 5, title: '[PBI] feat: five' };

  it('each get a TMPDIR of their own, removed after a failed session too', async () => {
    const out = await loop({
      items: [item],
      leaves: true,
      plan: [{ exit: 1, noPull: true, silent: true }],
    });
    const dirs = left(out.dir).map((line) => line.tmp);
    // the failed implementer, its repeat and the review
    expect(dirs).toHaveLength(3);
    expect(new Set(dirs).size).toBe(3);
    for (const dir of dirs) {
      expect(path.dirname(dir)).toBe(scratchRoot());
      expect(gone(dir), dir).toBe(true);
    }
    expect(out.merges).toHaveLength(1);
  });

  it('lose it when a stop request ends them', async () => {
    const out = await loop(
      { items: [item], leaves: true, hangs: true },
      { whenStdout: (text, stop) => text.includes('working') && stop() },
    );
    expect(out.status).toBe(130);
    const dirs = left(out.dir);
    expect(dirs).toHaveLength(1);
    expect(gone(dirs[0]!.tmp)).toBe(true);
  });

  it('lose the one a killed run left behind at the start of the next run', async () => {
    // a temp dir of this case alone: the loops of other test files sweep the shared one at their start. Short, so that
    // the scratch root stays below it
    const own = mkdtempSync(path.join(process.platform === 'win32' ? tmpdir() : '/tmp', 'dlv-t-'));
    onTestFinished(() => rmSync(own, { recursive: true, force: true }));
    const env = { TMPDIR: own, TEMP: own, TMP: own };
    // a run that is killed with its session directory in place
    const killed = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { createScratch } = await import(${JSON.stringify(module)});
console.log(createScratch().dir);
setInterval(() => {}, 1000);`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } },
    );
    const dir = await new Promise<string>((done) =>
      killed.stdout.once('data', (chunk) => done(String(chunk).trim())),
    );
    const ended = new Promise((done) => killed.once('exit', done));
    killed.kill('SIGKILL');
    await ended;
    expect(existsSync(dir)).toBe(true);
    const out = await loop({ items: [item] }, { env });
    expect(gone(dir)).toBe(true);
    expect(out.stdout).toContain('removed scratch directories of ended runs');
  });

  it('of the child-process host lose it after a failed session', async () => {
    const record = path.join(root, 'host-tmp');
    const host = processHost({
      root: repo,
      runDir: path.join(root, 'host-run'),
      command: () => [
        process.execPath,
        '-e',
        `const fs = require('fs');
fs.writeFileSync(process.env.TMPDIR + '/left', 'x');
fs.writeFileSync(${JSON.stringify(record)}, process.env.TMPDIR);
process.exit(1);`,
      ],
      prompt: () => '/deliver 5',
      env: async () => ({ ...process.env }),
      acquire: async () => () => {},
      stopped: () => false,
      enlist: () => () => {},
      sessionMs: 10_000,
      graceMs: 50,
      tickMs: 1,
    });
    const started = await host.startWorker({
      role: 'implementer',
      name: 'issue-5-implement',
      brief: '',
      branch: 'feat/5-five',
      base: 'main',
      model: 'sonnet',
      env: {},
    });
    expect(await host.waitAny([started.handle!], STAGE_TIMEOUT_S)).toMatchObject({
      state: 'error',
    });
    const dir = readFileSync(record, 'utf8');
    expect(path.dirname(dir)).toBe(scratchRoot());
    expect(gone(dir)).toBe(true);
  });
});

describe('the scratch rule', () => {
  it.each([
    'shared/implementation/SKILL.md',
    'shared/code-review/SKILL.md',
    'delivery/deliver/SKILL.md',
    'delivery/deliver-review/SKILL.md',
    'delivery/deliver/references/host-verbs.md',
    'delivery/host-claude-code/SKILL.md',
    'delivery/host-orca/SKILL.md',
    'delivery/host-poimen/SKILL.md',
  ])('%s points temporary files at TMPDIR', (file) => {
    const text = readFileSync(path.resolve(__dirname, '../../../skills', file), 'utf8');
    expect(text).toContain('TMPDIR');
  });
});
