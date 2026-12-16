// The ratchet on the size of the deliver scripts (#1774), against a fixture directory.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = path.resolve(__dirname, '../../scripts/ratchets/check-deliver-scripts-ratchet.mts');

describe('check-deliver-scripts-ratchet', () => {
  let dir: string;
  const write = (file: string, lines: number) =>
    writeFileSync(path.join(dir, 'skills/delivery/deliver/scripts', file), 'x\n'.repeat(lines));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-scripts-ratchet-'));
    mkdirSync(path.join(dir, 'skills/delivery/deliver/scripts/loop'), { recursive: true });
    mkdirSync(path.join(dir, 'scripts/ratchets'), { recursive: true });
    write('a.mts', 10);
    write('loop/b.mts', 5);
    expect(run('--init').status).toBe(0);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('passes at the baseline', () => {
    expect(run().status).toBe(0);
  });

  it('fails when a file in a subdirectory grows', () => {
    write('loop/b.mts', 6);
    const out = run();
    expect(out.status).toBe(1);
    expect(out.stdout + out.stderr).toContain('skills/delivery/deliver/scripts');
  });

  it('fails when a file is added', () => {
    write('new.mts', 1);
    expect(run().status).toBe(1);
  });
});
