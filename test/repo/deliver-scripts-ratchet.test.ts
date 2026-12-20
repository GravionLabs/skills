// The ratchet on the size of the deliver scripts (#1774, ceiling #1894), against a fixture directory.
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
  const run = () => spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-scripts-ratchet-'));
    mkdirSync(path.join(dir, 'skills/delivery/deliver/scripts/loop'), { recursive: true });
    write('a.mts', 5000);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('passes at the ceiling, counted over all subdirectories', () => {
    write('loop/b.mts', 700);
    expect(run().status).toBe(0);
  });

  it('fails one line above the ceiling and names the count and the ceiling', () => {
    write('loop/b.mts', 701);
    const out = run();
    expect(out.status).toBe(1);
    expect(out.stderr).toMatch(/5701\b.*\b5700\b/);
  });

  it('exits 2 without the directory', () => {
    rmSync(path.join(dir, 'skills'), { recursive: true });
    expect(run().status).toBe(2);
  });
});
