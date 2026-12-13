// planner: the chart mode and its reference (#1399), checked by structure.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectSkillHelp } from '../../helpers/skill-help';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/delivery/planner');
const conventions = path.join(root, 'skills/github/github-issue/references/decision-map.md');
const read = (file: string) => readFileSync(file, 'utf8');
const skill = read(path.join(dir, 'SKILL.md'));
const map = read(path.join(dir, 'references/map.md'));
const chart = map.split('\n## Chart\n')[1] ?? '';
const commit = (text: string) => /at commit `([0-9a-f]{7})`/.exec(text)?.[1];

describe('planner chart (#1399)', () => {
  it('map.md starts with the source line of the adapted text', () => {
    const first = map.split('\n')[2];
    expect(commit(first)).toBeDefined();
    expect(commit(first)).toBe(commit(read(conventions)));
  });

  it('has ## Chart with its limits and seven numbered steps', () => {
    expect(chart.match(/^### .+$/gm)).toEqual(['### Limits', '### Steps']);
    const steps = chart.split('### Steps\n')[1].match(/^\d+(?=\. )/gm);
    expect(steps).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('delegates to decision-map.md without repeating its sections', () => {
    expect(map.includes('`github-issue` `references/decision-map.md`')).toBe(true);
    expect(existsSync(conventions)).toBe(true);
    const headings = (text: string): string[] => text.match(/^## .+$/gm) ?? [];
    const repeated = headings(map).filter((h) => headings(read(conventions)).includes(h));
    expect(repeated).toEqual([]);
  });

  it('SKILL.md names the mode and the reference, with a description that triggers on it', () => {
    const modes = skill.split('\n## Modes\n')[1].split('\n## ')[0];
    const line = modes.split('\n').filter((l) => l.includes('`chart <nr>`'));
    expect(line.map((l) => l.includes('references/map.md'))).toEqual([true]);
    const description = /^description: '(.*)'$/m.exec(skill)?.[1] ?? '';
    expect(description.includes('chart #N')).toBe(true);
    expect(description.length).toBeLessThanOrEqual(200);
    expectSkillHelp(dir);
  });

  it('has a trigger eval for charting and is named in the group file', () => {
    const evals: { skill: string; shouldTrigger: string[] }[] = JSON.parse(
      read(path.join(root, 'evals/skill-triggers.json')),
    );
    const planner = evals.find((e) => e.skill === 'planner');
    expect(planner?.shouldTrigger.filter((p) => /chart .*map/i.test(p))).toHaveLength(1);
    const group = read(path.join(root, 'docs/agents-md-refs/delivery.md'));
    expect(group.includes('`chart <nr>`') && group.includes('references/map.md')).toBe(true);
  });
});
