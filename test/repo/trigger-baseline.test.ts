import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadEvals } from '../../scripts/skill-trigger-evals.mjs';
import { parseBaseline } from '../../scripts/skill-trigger-score.mjs';

const root = path.resolve(__dirname, '../..');
const file = path.join(root, 'evals/baselines/trigger.json');

// #1594: the committed baseline of the trigger evals stays usable as -Baseline and covers the eval set.
type Rates = { skill: string; positives: number; negatives: number };

describe('evals/baselines/trigger.json', () => {
  const baseline = parseBaseline(JSON.parse(fs.readFileSync(file, 'utf8')));

  it('names date, model, runs and commit and has the rates of each run', () => {
    expect(baseline.meta).toMatchObject({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      model: expect.stringMatching(/./),
      runs: expect.any(Number),
      commit: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
    expect(baseline.summary.overall.runs).toHaveLength(baseline.meta?.runs as number);
  });

  it('has an entry with sessions of both kinds for every skill of the eval set', () => {
    const measured = (baseline.summary.skills as Rates[])
      .filter((s) => s.positives > 0 && s.negatives > 0)
      .map((s) => s.skill);
    const skills = loadEvals(path.join(root, 'evals/skill-triggers.json')).map((e) => e.skill);
    expect(skills.filter((s) => !measured.includes(s))).toEqual([]);
  });
});
