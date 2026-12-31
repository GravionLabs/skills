import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-implementation');
const read = (file: string): string => readFileSync(path.join(dir, file), 'utf8');
const section = (text: string, heading: string): string =>
  text.split(`\n## ${heading}`)[1]?.split('\n## ')[0] ?? '';

describe('ng-implementation file naming', () => {
  it('takes the convention from the angular.json schematics settings', () => {
    const naming = section(read('SKILL.md'), 'File naming');
    expect(naming).toContain('`schematics`');
  });
});
