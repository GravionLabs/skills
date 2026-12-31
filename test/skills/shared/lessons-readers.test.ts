import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const skills = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(skills, p), 'utf8');

const readers = ['shared/implementation', 'shared/code-review', 'delivery/planner'];
// the roles the script accepts, from its parameter
const accepted = [
  .../ValidateSet\(([^)]*)\)/
    .exec(read('shared/lessons/scripts/Get-Lessons.ps1'))![1]
    .matchAll(/'([a-z]+)'/g),
].map((m) => m[1]);

describe.each(readers)('%s reads lessons', (skill) => {
  const text = read(`${skill}/SKILL.md`);
  const calls = [...text.matchAll(/(scripts\/[\w-]+\.ps1) -Role ([a-z]+)/g)];

  it('calls a script of the lessons skill with a role the script accepts', () => {
    expect(calls.length).toBeGreaterThan(0);
    for (const [, script, role] of calls) {
      expect(fs.existsSync(path.join(skills, 'shared/lessons', script))).toBe(true);
      expect(accepted.includes(role)).toBe(true);
    }
  });

  it('stays at most 100 lines', () => {
    expect(text.split('\n').length).toBeLessThanOrEqual(100);
  });
});
