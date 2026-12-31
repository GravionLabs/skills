import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(path.resolve(__dirname, '../../../skills/ng/ng-helix/SKILL.md'), 'utf8');

describe('ng-helix skill', () => {
  it('links only pages of the Helix repository', () => {
    const targets = [...skill.matchAll(/\]\(([^)]+)\)/g)].map(([, target]) => target);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets)
      expect(target).toMatch(
        /^https:\/\/github\.com\/GravionLabs\/helix\/blob\/main\/docs\/.+\.md$/,
      );
  });
});
