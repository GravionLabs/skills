// The risk level of a pull request is read from its `## Risk` section (#1319).
import { describe, expect, it } from 'vitest';
import { riskOfBody } from '../../../skills/delivery/deliver/scripts/review.mts';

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
