// deliver: the temp directory of each agent session (scratch.mts, #1298): the loop gives every session one as its
// `TMPDIR` and removes it however the session ends.
import { spawnSync } from 'node:child_process';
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScratch, scratchRoot } from '../../../skills/delivery/deliver/scripts/scratch.mts';

const module = pathToFileURL(path.resolve('skills/delivery/deliver/scripts/scratch.mts')).href;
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
