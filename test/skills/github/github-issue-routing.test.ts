import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skills = path.resolve(__dirname, '../../../skills');
const read = (rel: string): string => readFileSync(path.join(skills, rel), 'utf8');

describe('github-issue references', () => {
  it('has no batch-workflow reference file', () => {
    expect(existsSync(path.join(skills, 'github/github-issue/references/batch-workflow.md'))).toBe(
      false,
    );
  });

  it('create-from-plan.md exists and stays within 60 lines', () => {
    const doc = read('github/github-issue/references/create-from-plan.md');
    expect(doc.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
  });
});
