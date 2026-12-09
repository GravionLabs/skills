import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { countPins } from '../../scripts/ratchets/check-prose-pins-ratchet.mts';

const root = path.resolve(__dirname, '../..');
// Fixtures are built from parts so that this file holds no prose pin itself.
const E = 'expect';
const read = "const text = fs.readFileSync(p, 'utf8');";

describe('prose pin counter', () => {
  it('counts assertions on text read from a file', () => {
    const src = [
      read,
      `${E}(text).toContain('a sentence');`,
      `${E}(text).not.toMatch(/word/);`,
      `${E}(fs.readFileSync(p, 'utf8')).toContain('x');`,
    ].join('\n');
    expect(countPins(src)).toBe(3);
  });

  it('follows a local read helper', () => {
    const src = [
      "const read = (p: string) => fs.readFileSync(p, 'utf8');",
      "const skill = read('skills/x/SKILL.md');",
      `${E}(skill).toContain('a sentence');`,
      "function load() {\n  return fs.readFileSync('f', 'utf8');\n}",
      'const body = load();',
      `${E}(body).toMatch(/word/);`,
    ].join('\n');
    expect(countPins(src)).toBe(2);
  });

  it('ignores structure checks, other subjects and non-literal arguments', () => {
    const src = [
      read,
      "const out = run('x');",
      `${E}(out).toContain('stdout line');`,
      `${E}(text).toContain(term);`,
      `${E}(headings).toContain('## Input');`,
      `${E}(text.length).toBeLessThan(100);`,
    ].join('\n');
    expect(countPins(src)).toBe(0);
  });
});

describe('ratchets of this repository', () => {
  it('pass against their baselines (a new prose pin fails)', () => {
    const r = spawnSync(
      process.execPath,
      ['skills/shared/ratchet/scripts/run-ratchets.mts', '--dir', 'scripts/ratchets'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
