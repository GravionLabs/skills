import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const skillDir = path.resolve(__dirname, '../../../skills/shared/implementation');
const read = (file: string) =>
  fs.readFileSync(path.join(skillDir, file), 'utf-8').replace(/\r\n/g, '\n');
const quality = read('references/test-quality.md');

const bullets = (heading: string): string[] => {
  const section = quality.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? '';
  return section.split('\n').filter((line) => line.startsWith('- '));
};

describe('implementation: good tests', () => {
  it('has the five earlier rules and the three rules of the bar, each with a bold lead', () => {
    const leads = bullets('Rules').map((line) => /^- \*\*(.+?)\.\*\*/.exec(line)?.[1]);
    expect(leads).toEqual([
      'Behavior, not internals',
      'The seam of the issue',
      'No tautological assertions',
      'Vertical slices',
      'Refactor in review, not in the loop',
      'Fails on revert',
      'One layer',
      'Delete, do not update',
    ]);
  });

  it('checks the single layer before committing, next to the three earlier checks', () => {
    expect(bullets('Checks before committing')).toHaveLength(4);
  });

  it('has one table that gives a test to each of the four kinds, and three limits', () => {
    const section = quality.split('\n## Which test for what\n')[1]?.split('\n## ')[0] ?? '';
    const rows = section.split('\n').filter((line) => line.startsWith('| '));
    // header, separator and one row per kind, each with a kind and its test
    expect(rows).toHaveLength(6);
    expect(rows.filter((row) => !/^\| \S.* \| \S.* \|$/.test(row))).toEqual([]);
    expect(bullets('Which test for what')).toHaveLength(3);
  });

  it('design.md and the table point to each other', () => {
    expect(read('references/design.md').match(/`## Which test for what`/g)).toHaveLength(1);
    expect(quality.match(/\]\(design\.md\)/g)).toHaveLength(1);
  });

  it('names the commit of both sources', () => {
    expect(quality.match(/\b[0-9a-f]{40}\b/g)).toEqual([
      '49dd158d1076134a641b33efb035946536778336',
      '0d12fe625ba83e56e99d3cc59598a6e71f9385a9',
    ]);
  });

  it('points to the performance contracts in one line', () => {
    const links = [...quality.matchAll(/\]\((performance-contracts\.md)\)/g)];
    expect(links).toHaveLength(1);
    expect(fs.existsSync(path.join(skillDir, 'references', links[0][1]))).toBe(true);
  });

  it('names one test file name per language for a performance contract', () => {
    const contracts = read('references/performance-contracts.md');
    const rows = [...contracts.matchAll(/^\| (.+?) +\| `(.+?)` +\|$/gm)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([
      ['TypeScript, Angular', '*.performance.test.ts'],
      ['.NET', '*PerformanceTests.cs'],
      ['Python', 'test_*_performance.py'],
      ['Rust', 'tests/performance_*.rs'],
      ['Go', '*_performance_test.go'],
    ]);
    expect([...contracts.matchAll(/^\d\. /gm)]).toHaveLength(4);
  });

  it('keeps SKILL.md within 100 lines', () => {
    expect(read('SKILL.md').trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });
});
