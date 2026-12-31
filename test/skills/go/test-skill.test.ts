import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const goTest = readFileSync(path.resolve(__dirname, '../../../skills/go/go-test/SKILL.md'), 'utf8');

describe('go-test ## Review rules', () => {
  it('has the section and stays within 100 lines', () => {
    expect(goTest).toMatch(/^## Review rules$/m);
    expect(goTest.split('\n').length).toBeLessThanOrEqual(100);
  });
});
