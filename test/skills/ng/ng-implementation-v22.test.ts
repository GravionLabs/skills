import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-implementation');
const skill = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');

describe('ng-implementation', () => {
  it('keeps SKILL.md within 100 lines', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });

  it('names reference files of its own that exist, libraries.md among them', () => {
    // a `references/...` named right after another skill's name belongs to that skill
    const own = [...skill.matchAll(/(?<!` |of )`(references\/[\w-]+\.md)`/g)].map((m) => m[1]);
    expect(own.filter((ref) => !existsSync(path.join(dir, ref)))).toEqual([]);
    expect(new Set(own).has('references/libraries.md')).toBe(true);
  });
});
