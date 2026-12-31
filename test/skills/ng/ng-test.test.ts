import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(path.resolve(__dirname, '../../../skills/ng/ng-test/SKILL.md'), 'utf8');

describe('ng-test', () => {
  it('stays within 100 lines', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
