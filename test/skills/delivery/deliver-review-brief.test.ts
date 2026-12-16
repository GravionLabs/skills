// deliver: the review brief the loop builds (`loop/review-brief.mts`, #1804): criteria, diff and a checklist, no rule
// text of a skill and no skill file to read, short without the diff, a long diff cut with a note.
import { describe, expect, it } from 'vitest';
import {
  DIFF_LIMIT,
  criteriaOf,
  reviewBrief,
} from '../../../skills/delivery/deliver/scripts/loop/review-brief.mts';

const HEAD = 'a'.repeat(40);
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
    expect(brief).toContain('# #5 [PBI] feat(x): y\n\n- [ ] it works');
    expect(brief).not.toContain('long prose');
    expect(brief).not.toContain('Level: low.');
    expect(brief).toContain('M\tsrc/a.ts');
    expect(brief).toContain('# Checklist');
    expect(brief).not.toMatch(/\/SKILL\.md|\/references\/|deliver-review|code-review/);
  });

  it('stays under 6,000 characters without the diff, also with long criteria, Feature and verdict before', () => {
    const long = '- [ ] a criterion that goes on and on\n'.repeat(400);
    const brief = reviewBrief({
      ...input,
      issueText: issueText(long),
      issueFile: '/run/issue.md',
      featureText: issueText(long),
      previousText: JSON.stringify({ findings: [{ summary: 'x'.repeat(5000) }] }),
      changes: { files: '', diff: '' },
    });
    // the loop adds its worktree guard and scratch rule (~800 characters)
    expect(brief.length).toBeLessThan(5200);
    expect(brief).toContain('the whole text is in `/run/issue.md`');
  });

  it('cuts a diff over the limit and says where the rest is', () => {
    const diff = '+line\n'.repeat(DIFF_LIMIT / 3);
    const brief = reviewBrief({ ...input, changes: { files: 'M\ta', diff } });
    expect(brief.length).toBeLessThan(DIFF_LIMIT + 6000);
    expect(brief).toContain(`read the rest with \`git diff origin/main...${HEAD} -- <file>\``);
  });

  it('a short review of a merge carries no criteria, no diff and no checklist', () => {
    const brief = reviewBrief({ ...input, approved: 'b'.repeat(40) });
    expect(brief).toContain(`git diff ${'b'.repeat(40)} ${HEAD}`);
    expect(brief).not.toContain('it works');
    expect(brief).not.toContain('# Checklist');
  });

  it('criteriaOf: the whole document without an acceptance criteria section', () => {
    expect(criteriaOf('# #1 t\n\nonly prose\n')).toBe('# #1 t\n\nonly prose');
    expect(criteriaOf('# #1 t\n\n## Acceptance Criteria\n\n- [ ] c\n')).toBe('# #1 t\n\n- [ ] c');
  });
});
