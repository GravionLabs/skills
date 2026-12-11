// deliver: a high-risk pull request gets a second review on another model family (#1586): the config key, the merge of
// both verdicts and the leaf flow with two reviewer sessions per round.
import { describe, expect, it } from 'vitest';
import {
  type ConfigLayer,
  secondReview,
} from '../../../skills/delivery/deliver/scripts/resolve-model.mts';
import { mergeVerdicts, type Verdict } from '../../../skills/delivery/deliver/scripts/review.mts';
import { renderReport } from '../../../skills/delivery/deliver/scripts/run-report.mts';

const finding = (file: string, summary: string) => ({
  severity: 'blocking' as const,
  file,
  summary,
});
const changes = (...findings: Verdict['findings']): Verdict => ({
  verdict: 'changes',
  findings,
  unmet: [],
});
const approve: Verdict = { verdict: 'approve', findings: [], unmet: [] };

describe('models.secondReview', () => {
  const layer = (models: unknown, source: 'user' | 'repository' = 'repository'): ConfigLayer => ({
    source,
    file: `${source}.json`,
    config: { models },
  });

  it('is absent without the key and the last layer wins', () => {
    expect(secondReview([layer({})])).toBeUndefined();
    expect(secondReview(undefined)).toBeUndefined();
    expect(
      secondReview([
        layer({ secondReview: { harness: 'claude', model: 'opus' } }, 'user'),
        layer({ secondReview: { harness: 'copilot', model: 'gpt-5.5' } }),
      ]),
    ).toEqual({ harness: 'copilot', model: 'gpt-5.5' });
  });

  it('refuses a wrong harness or model', () => {
    expect(() => secondReview([layer({ secondReview: { harness: 'x', model: 'a' } })])).toThrow(
      /secondReview.harness/,
    );
    expect(() =>
      secondReview([layer({ secondReview: { harness: 'claude', model: 'a b' } })]),
    ).toThrow(/secondReview.model/);
  });
});

describe('mergeVerdicts', () => {
  it('approves only when both approve', () => {
    expect(mergeVerdicts(approve, approve).verdict).toBe('approve');
    expect(mergeVerdicts(approve, changes(finding('a.ts', 'bug'))).verdict).toBe('changes');
    expect(mergeVerdicts(changes(finding('a.ts', 'bug')), approve).verdict).toBe('changes');
  });

  it('keeps every finding of both and marks the ones with the same file and summary consensus', () => {
    const merged = mergeVerdicts(changes(finding('a.ts', 'bug'), finding('b.ts', 'only first')), {
      ...changes(finding('a.ts', 'bug'), finding('c.ts', 'only second')),
      unmet: ['crit'],
    });
    expect(merged.verdict).toBe('changes');
    expect(merged.findings).toEqual([
      { ...finding('a.ts', 'bug'), consensus: true },
      finding('b.ts', 'only first'),
      finding('c.ts', 'only second'),
    ]);
    expect(merged.unmet).toEqual(['crit']);
  });
});

describe('run report', () => {
  it('says second review: not configured for a high-risk round without the key', () => {
    const events = [
      {
        seq: 1,
        type: 'step.started',
        task: 'issue-5',
        step: { name: 'review-1' },
        deliver: { role: 'reviewer', secondReview: 'not configured' },
      },
    ];
    expect(renderReport(events as never, 'run')).toContain('second review: not configured');
  });
});
