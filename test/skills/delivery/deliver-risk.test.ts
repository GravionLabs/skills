// The risk level of a pull request is read from its `## Risk` section (#1319).
import { describe, expect, it } from 'vitest';
import {
  changedFilesOr,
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
    expect(judgeRisk(pr('medium'), pbi('medium'))).toEqual({
      level: 'medium',
      expected: 'medium',
      raised: false,
    });
  });

  it('keeps a raised level', () => {
    expect(judgeRisk(pr('high'), pbi('low'))).toMatchObject({ level: 'high', raised: true });
  });

  it('says raised only for a level above the floor (#1427)', () => {
    expect(judgeRisk(pr('medium'), pbi('medium')).raised).toBe(false);
    expect(judgeRisk(pr('low'), pbi('high')).raised).toBe(false);
    expect(judgeRisk('## Summary\n\nx\n', pbi('low')).raised).toBe(false);
  });

  it('holds a lower level at the floor', () => {
    expect(judgeRisk(pr('low'), pbi('high')).level).toBe('high');
  });

  it('reads no Lowered line and no Merge: lead (#1459)', () => {
    const body = pr(
      'medium',
      'Lowered: only the docs of the format changed, no file is written.\n',
    );
    expect(judgeRisk(body, pbi('high', 'Merge: lead.\n'))).toEqual({
      level: 'high',
      expected: 'high',
      raised: false,
    });
  });

  it('behaves as today without the section in the issue', () => {
    expect(judgeRisk(pr('low'), '## What\n\nx\n')).toEqual({ level: 'low', raised: false });
    expect(judgeRisk(pr('high'))).toEqual({ level: 'high', raised: false });
  });

  it('has no level without one in the pull request, whatever the issue says', () => {
    expect(judgeRisk('## Summary\n\nx\n', pbi('low'))).toEqual({ expected: 'low', raised: false });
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

describe('judgeRisk: workflow, composite action and CODEOWNERS changes are high (#1757)', () => {
  it.each([
    '.github/workflows/ci.yml',
    '.github/actions/setup/action.yml',
    '.github/CODEOWNERS',
    'CODEOWNERS',
    'docs/CODEOWNERS',
    '.GitHub/Workflows/CI.yml',
  ])('makes a stated low level high for %s', (file) => {
    expect(judgeRisk(pr('low'), pbi('low'), ['src/a.ts', file])).toEqual({
      level: 'high',
      expected: 'low',
      raised: false,
      highRisk: [file],
    });
  });

  it('counts the old name of a rename', () => {
    expect(judgeRisk(pr('medium'), '', ['ci.yml', '.github/workflows/ci.yml']).level).toBe('high');
  });

  it.each([
    ['no such file', ['src/a.ts', '.github/dependabot.yml', 'docs/workflows/a.md']],
    ['no files', []],
    ['unread files', undefined],
  ])('keeps the stated level for %s', (_name, files) => {
    expect(judgeRisk(pr('low'), pbi('low'), files)).toEqual({
      level: 'low',
      expected: 'low',
      raised: false,
    });
  });

  it('gives no level without one in the pull request: a person merges', () => {
    expect(judgeRisk('', pbi('low'), ['.github/workflows/ci.yml']).level).toBeUndefined();
  });
});

describe('changedFilesOr', () => {
  it('returns the files, or none when the read fails', () => {
    expect(changedFilesOr(() => ['a'])).toEqual(['a']);
    expect(
      changedFilesOr(() => {
        throw new Error('HTTP 500');
      }),
    ).toBeUndefined();
  });
});
