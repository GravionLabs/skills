import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const file = path.resolve(
  __dirname,
  '../../../skills/ng/ng-implementation/references/version-notes.md',
);
const text = readFileSync(file, 'utf8');
const section = (heading: string): string =>
  text.split(`\n## ${heading}`)[1]?.split('\n## ')[0] ?? '';

describe('ng-implementation version notes', () => {
  it('has its sections', () => {
    for (const heading of [
      'Upgrades',
      'Signals and resources',
      'Signal Forms',
      'Dependency injection',
      'Router',
      'Templates and compiler',
      'Preview and experimental APIs',
    ]) {
      expect(section(heading), heading).not.toBe('');
    }
  });
});
