import * as fs from 'fs';
import * as path from 'path';

// Structure only (docs/agents-md-refs/tests.md): sections and the trigger evals, no wording.
const dir = path.resolve(__dirname, '../../../skills/delivery/planner');
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
const ready = fs.readFileSync(path.join(dir, 'references/ready.md'), 'utf-8');

describe('planner refine definition of ready (#891)', () => {
  it('has no heading glued to the end of a line of the body (#1663)', () => {
    expect(skill.split('\n').filter((line) => /[.:!?)]#{2,} /.test(line))).toEqual([]);
  });

  it('ready.md has the steps of refine, a list per level, the mark and the summary', () => {
    expect(ready.split('\n').filter((l) => l.startsWith('## '))).toEqual([
      '## Steps of refine',
      '## Objective',
      '## Epic',
      '## Feature',
      '## PBI',
      '## Bug',
      '## Research and review',
      '## Milestone',
      '## Ready mark',
      '## Ready summary',
    ]);
  });

  it('every section of ready.md that a file of the skill names exists', () => {
    const headings = new Set(ready.split('\n').filter((l) => l.startsWith('## ')));
    const files = [
      'SKILL.md',
      ...fs.readdirSync(path.join(dir, 'references')).map((f) => `references/${f}`),
    ];
    const named = files.flatMap((file) =>
      [
        ...fs
          .readFileSync(path.join(dir, file), 'utf-8')
          .matchAll(/`(?:references\/)?ready\.md`,? `(## [^`]+)`/g),
      ].map((m) => `${file}: ${m[1]}`),
    );
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((n) => !headings.has(n.split(': ')[1]))).toEqual([]);
  });

  it('trigger evals cover refine on a PBI without acceptance criteria', () => {
    const evals = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../evals/skill-triggers.json'), 'utf-8'),
    );
    const p = evals.find((e: { skill: string }) => e.skill === 'planner');
    expect(
      p.shouldTrigger.some(
        (x: string) => /refine/i.test(x) && /PBI/.test(x) && /acceptance criteria/i.test(x),
      ),
    ).toBe(true);
  });
});
