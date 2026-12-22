import { describe, expect, it } from 'vitest';
import { overlaps } from '../../../skills/delivery/deliver/scripts/touches.mts';

describe('overlaps', () => {
  it.each([
    [['docs/releasing.md'], ['docs/releasing.md'], undefined],
    [['CHANGELOG.md'], ['CHANGELOG.md'], undefined],
    [['pkg/CHANGELOG.md'], ['pkg/CHANGELOG.md'], undefined],
    [['docs/guide/a.mdx'], ['docs/guide/a.mdx'], undefined],
    [['docs'], ['docs/x.md'], 'docs'],
    [['docs/adr/0030-x.md'], ['docs/adr/0030-x.md'], 'docs/adr/0030-x.md'],
    [['skills/a/SKILL.md'], ['skills/a/SKILL.md'], 'skills/a/SKILL.md'],
    [['README.md'], ['README.md'], 'README.md'],
    [['docs/x.json'], ['docs/x.json'], 'docs/x.json'],
    [['src/x.ts', 'docs/x.md'], ['src/x.ts'], 'src/x.ts'],
  ])('%j vs %j gives %j', (a, b, expected) => {
    expect(overlaps(a, b)).toBe(expected);
  });
});
