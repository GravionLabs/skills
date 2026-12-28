// The `Design:` line of a planned PBI (#2011): one format for planner, refine and the issue templates.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const planner = 'skills/delivery/planner/references';

describe('the Design line of a planned PBI', () => {
  it.each([
    `${planner}/slicing.md`,
    `${planner}/plan-schema.md`,
    `${planner}/ready.md`,
    '.github/ISSUE_TEMPLATE/pbi.md',
    '.github/ISSUE_TEMPLATE/bug_report.md',
    'docs/specs/planner.md',
    'site/guides/plan-an-issue.md',
  ])('%s states it in one format', (file) => {
    const formats = new Set(read(file).match(/Design: <[^>]*>(?:; <[^>]*>)+/g));
    expect([...formats]).toEqual([
      'Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>',
    ]);
  });

  it('has its rule in a section of slicing.md', () => {
    const headings = read(`${planner}/slicing.md`).split('\n');
    expect(headings.indexOf('## Design')).toBeGreaterThan(-1);
  });

  it('has a field for the hint in the result of refine --check', () => {
    const keys = [...read(`${planner}/check.md`).matchAll(/"(\w+)":/g)].map((m) => m[1]);
    expect(keys).toEqual(['items', 'number', 'ready', 'questions', 'hints']);
  });
});
