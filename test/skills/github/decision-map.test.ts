import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const issue = path.resolve(__dirname, '../../../skills/github/github-issue');
const read = (rel: string): string => readFileSync(path.join(issue, rel), 'utf8');

const section = (doc: string, heading: string): string =>
  doc.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? '';

const code = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

const firstCells = (text: string): string[] =>
  [...text.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]);

const types = ['research', 'prototype', 'grilling', 'task'].map((t) => `decision:${t}`);

describe('github-issue decision map (#1396)', () => {
  const doc = read('references/decision-map.md');

  it('starts with the source line naming the upstream commit', () => {
    const first = doc.split('\n').filter((l) => l !== '')[1];
    expect(first.startsWith('Adapted from the `wayfinder` skill')).toBe(true);
    expect(code(first)).toEqual(['wayfinder', 'fe3b143']);
  });

  it('defines the four sections of the map', () => {
    expect(firstCells(section(doc, 'The map'))).toEqual([
      '## Destination',
      '## Decisions so far',
      '## Not yet specified',
      '## Out of scope',
    ]);
  });

  it('labels a decision PBI with needs-decision and one of four types', () => {
    const labels = section(doc, 'Decision PBI')
      .split('\n')
      .find((l) => l.startsWith('- Labels:'))!;
    expect(code(labels).slice(0, 2)).toEqual(['pbi', 'needs-decision']);
    expect(firstCells(section(doc, 'Types'))).toEqual(types);
  });

  it('has a refer-by-name rule', () => {
    expect(section(doc, 'Refer by name').trim()).not.toBe('');
  });

  it('is named by SKILL.md, which stays within 100 lines', () => {
    const skill = read('SKILL.md');
    expect(code(section(skill, 'Issue Types'))).toEqual(
      expect.arrayContaining(['references/decision-map.md', 'decision:<type>']),
    );
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });

  it('create-from-plan.md needs only the question for a decision item', () => {
    const rule = read('references/create-from-plan.md')
      .split('\n')
      .find((l) => l.startsWith('An item with a `decision:<type>` label'))!
      .split('. ')[0];
    const named = code(rule).filter((c) => c.startsWith('## ') || c === 'needs-decision');
    expect(named).toEqual(['needs-decision', '## Question']);
  });
});
