import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const group = path.resolve(__dirname, '../../../skills/kotlin');

describe.each(['kotlin-implementation', 'kotlin-test'])('%s', (name) => {
  const skill = readFileSync(path.join(group, name, 'SKILL.md'), 'utf8');

  it('has one Review rules section and stays within 100 lines', () => {
    expect(skill.split(/^## Review rules$/m)).toHaveLength(2);
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('links only reference files of its own that exist', () => {
    // a `references/...` named right after another skill's name belongs to that skill
    const own = [...skill.matchAll(/(?<!` |of )`(references\/[\w-]+\.md)`/g)].map((m) => m[1]);
    expect(own.length).toBeGreaterThan(0);
    expect(own.filter((ref) => !existsSync(path.join(group, name, ref)))).toEqual([]);
  });
});
