// The risk level of a pull request is read from its `## Risk` section (#1319).
import { describe, expect, it } from 'vitest';
import {
  issueOfBranch,
  judgeRisk,
  riskOfBody,
} from '../../../skills/delivery/deliver/scripts/review.mts';

describe('riskOfBody', () => {
  it.each(['low', 'medium', 'high'])('reads the level %s', (level) => {
    const body = `## Summary\n\nx\n\n## Risk\n\nLevel: ${level}. Merges. Backout: revert.\n`;
    expect(riskOfBody(body)).toBe(level);
  });

  it('reads CRLF line ends and stops at the next section', () => {
    expect(riskOfBody('## Risk\r\n\r\nLevel: medium\r\n## Changes\r\nLevel: high.\r\n')).toBe(
      'medium',
    );
  });

  it('takes the highest of several levels', () => {
    expect(riskOfBody('## Risk\nLevel: low.\n## Risk\nLevel: high.\nLevel: medium.')).toBe('high');
  });

  it.each([
    ['an empty body', ''],
    ['no section', '## Summary\n\nLevel: low.\n'],
    ['a section without a level', '## Risk\n\nRisk: not assessed\n'],
    ['an unknown word', '## Risk\n\nLevel: tiny.\n'],
    ['a longer word', '## Risk\n\nLevel: lowest.\n'],
    ['an unfilled template', '## Risk\n\nLevel: low|medium|high.\n'],
    ['another heading', '## Risks\n\nLevel: low.\n'],
    ['a subsection heading', '### Risk\n\nLevel: low.\n'],
    ['a code fence', '```markdown\n## Risk\n\nLevel: low.\n```\n'],
    ['an HTML comment', '<!--\n## Risk\n\nLevel: low.\n-->\n'],
    ['an unclosed HTML comment', 'text <!--\n## Risk\n\nLevel: low.\n'],
  ])('knows no level for %s', (_name, body) => {
    expect(riskOfBody(body)).toBeUndefined();
  });
});

const pr = (level: string, extra = '') =>
  `## Risk\n\nLevel: ${level}. x. Backout: revert.\n${extra}`;
const pbi = (level: string, extra = '') =>
  `## What\n\nx\n\n## Risk\n\nLevel: ${level}. Why.\n${extra}`;

describe('judgeRisk: the expected risk of the issue is the floor (ADR 0020)', () => {
  it('keeps the level of the pull request when it is at the floor', () => {
    expect(judgeRisk(pr('medium'), pbi('medium'))).toMatchObject({
      level: 'medium',
      review: 'medium',
      lowered: false,
    });
  });

  it('keeps a raised level', () => {
    expect(judgeRisk(pr('high'), pbi('low'))).toMatchObject({
      level: 'high',
      review: 'high',
      raised: true,
    });
  });

  it('says raised only for a level above the floor (#1427)', () => {
    expect(judgeRisk(pr('medium'), pbi('medium')).raised).toBe(false);
    expect(judgeRisk(pr('low'), pbi('high')).raised).toBe(false);
    expect(judgeRisk('## Summary\n\nx\n', pbi('low')).raised).toBe(false);
  });

  it('holds a lower level at the floor without a sentence', () => {
    expect(judgeRisk(pr('low'), pbi('high'))).toMatchObject({
      level: 'high',
      review: 'high',
      lowered: false,
    });
  });

  it('lets a lower level stand with a Lowered sentence, the review tier still uses the higher', () => {
    const body = pr(
      'medium',
      'Lowered: only the docs of the format changed, no file is written.\n',
    );
    expect(judgeRisk(body, pbi('high'))).toMatchObject({
      level: 'medium',
      review: 'high',
      lowered: true,
    });
  });

  it('does not take a Lowered line without a sentence', () => {
    expect(judgeRisk(pr('low', 'Lowered: ok\n'), pbi('high')).level).toBe('high');
  });

  it('does not take a Lowered line in the issue as the pull request', () => {
    expect(judgeRisk(pr('low'), pbi('high', 'Lowered: a sentence of four words.\n')).level).toBe(
      'high',
    );
  });

  it('behaves as today without the section in the issue', () => {
    expect(judgeRisk(pr('low'), '## What\n\nx\n')).toEqual({
      level: 'low',
      review: 'low',
      lowered: false,
      accepted: false,
      raised: false,
    });
    expect(judgeRisk(pr('high'))).toMatchObject({ level: 'high', accepted: false, raised: false });
  });

  it('has no level without one in the pull request, whatever the issue says', () => {
    expect(judgeRisk('## Summary\n\nx\n', pbi('low'))).toMatchObject({ expected: 'low' });
    expect(judgeRisk('## Summary\n\nx\n', pbi('low')).level).toBeUndefined();
    expect(judgeRisk('## Summary\n\nx\n', pbi('low')).review).toBeUndefined();
  });

  it('accepts a high risk only from the issue with Level high and Merge: lead', () => {
    expect(judgeRisk(pr('high'), pbi('high', 'Merge: lead.\n')).accepted).toBe(true);
    expect(judgeRisk(pr('high'), pbi('high')).accepted).toBe(false);
    expect(judgeRisk(pr('high'), pbi('medium', 'Merge: lead.\n')).accepted).toBe(false);
    expect(judgeRisk(pr('high', 'Merge: lead.\n'), pbi('high')).accepted).toBe(false);
  });
});

describe('issueOfBranch', () => {
  it('reads the number of <type>/<nr>-<slug>', () => {
    expect(issueOfBranch('feat/1366-pbis-carry')).toBe(1366);
  });

  it.each(['main', 'release/next', 'feat/x-1366', 'feat/0-x'])(
    'knows no issue for %s',
    (branch) => {
      expect(issueOfBranch(branch)).toBeUndefined();
    },
  );
});
