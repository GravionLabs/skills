// deliver: the review brief the loop builds (`loop/review-brief.mts`, #1804): criteria, out of scope, Feature scope,
// diff and a checklist, no rule text of a skill and no skill file to read, short without the diff, only a long diff cut.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DIFF_LIMIT,
  criteriaOf,
  reviewBrief,
} from '../../../skills/delivery/deliver/scripts/loop/review-brief.mts';

const HEAD = 'a'.repeat(40);
const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/review-brief/${name}`, import.meta.url), 'utf8');
const issue1804 = fixture('issue-1804.md');
const feature1806 = fixture('feature-1806.md');
const issueText = (criteria: string) =>
  `# #5 [PBI] feat(x): y\n\n## Overview\n\nlong prose\n\n## Acceptance criteria\n\n${criteria}\n\n## Risk\n\nLevel: low.\n`;
const input = {
  issue: 5,
  base: 'main',
  head: HEAD,
  issueText: issueText('- [ ] it works'),
  changes: { files: 'M\tsrc/a.ts', diff: '+a' },
};

describe('reviewBrief (#1804)', () => {
  it('carries the criteria, the files and the diff, and names no skill or reference', () => {
    const brief = reviewBrief(input);
    expect(brief).toContain('# #5 [PBI] feat(x): y\n\n## Acceptance criteria\n\n- [ ] it works');
    expect(brief).not.toContain('long prose');
    expect(brief).not.toContain('Level: low.');
    expect(brief).toContain('M\tsrc/a.ts');
    expect(brief).toContain('# Checklist');
    expect(brief).not.toMatch(/\/SKILL\.md|\/references\/|deliver-review|code-review/);
  });

  it('keeps the whole criteria, the out of scope and the Feature scope of #1804 and #1806, under 6,000 without the diff', () => {
    const brief = reviewBrief({
      ...input,
      issue: 1804,
      issueText: issue1804,
      issueFile: '/run/issue.md',
      featureText: feature1806,
      featureFile: '/run/feature.md',
      changes: { files: '', diff: '' },
    });
    const criteria = issue1804.split('## Acceptance criteria\n')[1].split('\n## ')[0].trim();
    expect(criteria.length).toBeGreaterThan(1600);
    expect(brief).toContain(criteria);
    expect(brief).toContain('## Out of scope\n\n- The merge timing (#1805).');
    expect(brief).toContain('**Out of scope**\n\n- The lead in poimen.');
    expect(brief).toContain('**In scope**');
    expect(brief).toContain('## Definition of Done');
    expect(brief).not.toContain('cut at');
    expect(brief).not.toMatch(/^## (Overview|Risk|Decisions|Background)/m);
    expect(brief).toContain('The whole text is in `/run/issue.md`.');
    // the loop adds its worktree guard and scratch rule (~800 characters)
    expect(brief.length).toBeLessThan(5200);
  });

  it('cuts no long criteria and no long verdict before: only the diff has a limit', () => {
    const long = '- [ ] a criterion that goes on and on\n'.repeat(100);
    const previous = JSON.stringify({
      findings: [{ summary: 'x'.repeat(3000) }],
    });
    const brief = reviewBrief({
      ...input,
      issueText: issueText(long),
      previousText: previous,
    });
    expect(brief).toContain(long.trim());
    expect(brief).toContain(previous);
    expect(brief).not.toContain('cut at');
  });

  it('cuts a diff over the limit and says where the rest is', () => {
    const diff = '+line\n'.repeat(DIFF_LIMIT / 3);
    const brief = reviewBrief({ ...input, changes: { files: 'M\ta', diff } });
    expect(brief.length).toBeLessThan(DIFF_LIMIT + 6000);
    expect(brief).toContain(`read the rest with \`git diff origin/main...${HEAD} -- <file>\``);
  });

  it('asks for the two design cases and no new design finding in a later round', () => {
    const line = reviewBrief(input)
      .split('\n')
      .find((l) => l.startsWith('- Design blocks'));
    expect(line).toMatch(/only if the diff adds or worsens/);
    expect(line).toMatch(/stated limit or boundary/);
    expect(line).toMatch(/second responsibility.*name both and the new home/);
    expect(line).toMatch(/none new on lines unchanged since the `head` of the verdict before/);
  });

  it('a short review of a merge carries no criteria, no diff and no checklist', () => {
    const brief = reviewBrief({ ...input, approved: 'b'.repeat(40) });
    expect(brief).toContain(`git diff ${'b'.repeat(40)} ${HEAD}`);
    expect(brief).not.toContain('it works');
    expect(brief).not.toContain('# Checklist');
  });

  it('criteriaOf: the whole document without an acceptance criteria section', () => {
    expect(criteriaOf('# #1 t\n\nonly prose\n')).toBe('# #1 t\n\nonly prose');
    expect(criteriaOf('# #1 t\n\n## Acceptance Criteria\n\n- [ ] c\n')).toBe(
      '# #1 t\n\n## Acceptance Criteria\n\n- [ ] c',
    );
  });
});
