import * as fs from 'fs';
import * as path from 'path';

// Structure only (docs/agents-md-refs/tests.md): pointers, sections and the form of a criterion, no wording.
const dir = path.resolve(__dirname, '../../../skills/delivery/planner');
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
const ready = fs.readFileSync(path.join(dir, 'references/ready.md'), 'utf-8');
const governance = fs.readFileSync(path.join(dir, 'references/governance.md'), 'utf-8');

const SCENARIO_HEADING = '## Scenario criteria';

describe('planner governance (#86)', () => {
  it('SKILL.md and ready.md have one pointer to governance.md each', () => {
    expect(skill.split('references/governance.md').length - 1).toBe(1);
    expect(ready.split('references/governance.md').length - 1).toBe(1);
  });

  it('SKILL.md stays within 100 lines', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('scenario criteria: the section carries the criterion form with the three change words', () => {
    const section = governance.split(`\n${SCENARIO_HEADING}\n`)[1].split('\n## ')[0];
    const template = section.split('```markdown\n')[1].split('\n```')[0];
    const form = template.match(
      /^- \[ \] Scenario \(([a-z|]+)\): <requirement> \/ <scenario name> — WHEN <trigger> THEN <outcome>$/,
    );
    expect(form?.[1].split('|')).toEqual(['added', 'changed', 'removed']);
  });

  it('readiness refers to the scenario criteria section', () => {
    const readiness = governance.split('\n## Readiness\n')[1];
    expect(readiness.includes(SCENARIO_HEADING)).toBe(true);
  });
});
