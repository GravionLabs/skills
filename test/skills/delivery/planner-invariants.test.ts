import * as fs from 'fs';
import * as path from 'path';

// Structure only (docs/agents-md-refs/tests.md): sections, counts and files, no wording.
const pk = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(pk, p), 'utf-8');
const skillDir = 'delivery/planner';

describe('planner invariants section (#484)', () => {
  const ref = read(`${skillDir}/references/invariants.md`);

  it('invariants.md holds the five checklist items', () => {
    const items = ref
      .split('## Checklist')[1]
      .split('\n## ')[0]
      .match(/^\d\. .+$/gm)!;
    expect(items).toHaveLength(5);
  });

  it('invariants.md has its sections', () => {
    expect(ref.split('\n').filter((l) => l.startsWith('## '))).toEqual([
      '## Checklist',
      '## Wording',
      '## Placement',
    ]);
  });

  it('PBI template has Risk and no Definition of Done, where invariants.md places the section before Risk', () => {
    const tpl = fs.readFileSync(
      path.resolve(__dirname, '../../../.github/ISSUE_TEMPLATE/pbi.md'),
      'utf-8',
    );
    const headings = tpl.match(/^## .+$/gm)!;
    expect(headings).toContain('## Risk');
    expect(headings).not.toContain('## Definition of Done');
    expect(headings).not.toContain('## Background');
    expect(headings.indexOf('## Technical Notes')).toBe(headings.indexOf('## Risk') - 1);
  });

  it('has no Task issue template any more (#890)', () => {
    expect(fs.existsSync(path.join(pk, 'github/github-issue/references/task-issues.md'))).toBe(
      false,
    );
  });
});
