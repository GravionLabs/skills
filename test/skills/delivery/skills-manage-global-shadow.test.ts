import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Structure only (docs/agents-md-refs/tests.md): the section exists, no wording.
const doc = fs.readFileSync(
  path.resolve(__dirname, '../../../skills/delivery/skills-manage/references/after-install.md'),
  'utf8',
);

describe('skills-manage after-install: global copy shadows the project install', () => {
  it('has the section', () => {
    expect(doc.split('\n').includes('## Global and project copies')).toBe(true);
  });
});
