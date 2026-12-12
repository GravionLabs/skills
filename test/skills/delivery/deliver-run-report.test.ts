// deliver: the run report (#1367) is rendered from the events of a run alone, here from a fixture run folder.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderReport, writeReport } from '../../../skills/delivery/deliver/scripts/run-report.mts';
import { readRunEvents } from '../../../skills/delivery/deliver/scripts/gates/limits.mts';

const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'skills/delivery/deliver/scripts/run-report.mts');
const fixture = path.join(__dirname, 'fixtures/run-report/run-1.jsonl');

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'run-report-'));
  copyFileSync(fixture, path.join(dir, 'run-1.jsonl'));
  copyFileSync(path.join(path.dirname(fixture), 'run-2.jsonl'), path.join(dir, 'run-2.jsonl'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const report = () => renderReport(readRunEvents(dir, 'run-1')!, 'run-1');

describe('run report', () => {
  it('draws one flow per leaf: every worker step with role, model, minutes, tokens and cost, then the end', () => {
    const text = report();
    expect(text).toContain('## #12');
    expect(text).toContain('## #13');
    expect(text).toContain('flowchart LR');
    expect(text).toContain('implement: implementer<br/>opus · 10 min<br/>~10,500 tokens · ~$0.42');
    expect(text).toContain('review-1: reviewer<br/>sonnet · 3 min<br/>600 tokens · $0.10');
    // order of the rounds, ending in the merge
    expect(text).toContain('n0 --> n1 --> n2 --> n3 --> fin');
    expect(text).toContain('fin(("merged"))');
    // a leaf that ended without a merge says how
    expect(text).toContain('fin{{"stop: owner-decides"}}');
  });

  it('writes n/a for what was not measured and ~ for an estimate', () => {
    const text = report();
    expect(text).toContain('fix-1: implementer<br/>opus · 4 min<br/>n/a tokens · n/a');
    expect(text).toContain('~$0.42');
    expect(text).not.toContain('NaN');
  });

  it('totals per role, per leaf and for the run, and names the lead, its cost and its peak context', () => {
    const text = report();
    expect(text).toContain('| reviewer | 2 | 4 min | ≥600 | $0.15 |');
    expect(text).toContain('| lead | 1 | n/a | 2,000 | $0.90 |');
    expect(text).toContain('| #13 | 1 | 5 min | n/a | n/a |');
    expect(text).toContain('| run | 6 | 23 min |');
    expect(text).toContain(
      'Lead: fable on claude, session lead-1; cost $0.90; peak context 88,000 tokens.',
    );
  });

  it('writes <events>/<run>/report.md, again on an old run, with no network', () => {
    const file = writeReport(dir, 'run-1');
    expect(file).toBe(path.join(dir, 'run-1', 'report.md'));
    expect(readFileSync(file!, 'utf8')).toBe(report());
    expect(writeReport(dir, 'run-1')).toBe(file);
    const out = execFileSync(process.execPath, [script, '--run', 'run-1', '--events', dir], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', HTTPS_PROXY: 'http://127.0.0.1:9', GH_TOKEN: '' },
    });
    expect(out.trim()).toBe(file);
  });

  it('counts a retried step once: the failed try shows n/a and the retry keeps the record', () => {
    const started = (seq: number) => ({
      seq,
      type: 'step.started',
      task: 'issue-5',
      step: { name: 'review-1' },
      deliver: { role: 'reviewer', model: 'sonnet' },
    });
    const text = renderReport(
      [
        { seq: 1, type: 'run.started' },
        started(2),
        started(3),
        {
          seq: 4,
          type: 'step.finished',
          task: 'issue-5',
          step: { name: 'review-1' },
          deliver: {
            worker: {
              model: 'sonnet',
              seconds: 120,
              usage: { cost: { value: 1, basis: 'measured' } },
            },
          },
        },
        { seq: 5, type: 'run.finished', outcome: 'succeeded' },
      ],
      'r',
    );
    expect(text).toContain('| reviewer | 2 | ≥2 min | n/a | ≥$1.00 |');
    expect(text).not.toContain('$2.00');
  });

  it('ends a leaf by the events as leaf.mts writes them: merged and hand-over name the issue, not a task', () => {
    const started = (seq: number, issue: number) => ({
      seq,
      type: 'step.started',
      task: `issue-${issue}`,
      step: { name: 'implement' },
      deliver: { role: 'implementer', model: 'opus' },
    });
    const text = renderReport(
      [
        started(1, 7),
        { seq: 2, type: 'deliver.merged', deliver: { repo: 'o/r', issue: 7, pr: 'u' } },
        { seq: 3, type: 'task.finished', task: 'issue-7', outcome: 'succeeded' },
        started(4, 8),
        {
          seq: 5,
          type: 'deliver.handover',
          deliver: { repo: 'o/r', issue: 8, class: 'owner-merges' },
        },
        { seq: 6, type: 'task.finished', task: 'issue-8', outcome: 'succeeded' },
      ],
      'r',
    );
    expect(text).toContain('fin(("merged"))');
    expect(text).toContain('fin{{"hand-over: owner-merges"}}');
    expect(text).not.toContain('fin{{"stop');
  });

  it('writes nothing for a run without events and reports no peak context the lead did not give', () => {
    expect(writeReport(dir, 'missing')).toBeUndefined();
    expect(existsSync(path.join(dir, 'missing'))).toBe(false);
    const text = renderReport(
      [
        { seq: 1, type: 'run.started' },
        { seq: 2, type: 'run.finished', outcome: 'succeeded' },
      ],
      'r',
    );
    expect(text).toContain('No leaf in this run.');
    expect(text).toContain('peak context n/a');
  });

  const section = (text: string, title: string) =>
    text.split(`### ${title}\n`)[1]!.split('\n###')[0]!;

  it('shows fix rounds, red CI after a green gate, gate time and hand-overs by reason code', () => {
    const text = renderReport(readRunEvents(dir, 'run-2')!, 'run-2');
    const rounds = section(text, 'Fix rounds');
    expect(rounds).toContain('| #20 | 2 |');
    expect(rounds).toContain('| #21 | 0 |');
    expect(rounds).toContain('Distribution: 0 round(s): 1 issue(s), 2 round(s): 1 issue(s).');
    // #20: red twice, each after a green gate; the rerun and the gate word of one head count once
    expect(section(text, 'Red CI after a green gate')).toContain('| #20 | 2 |');
    expect(section(text, 'Red CI after a green gate')).toContain('| #21 | n/a |');
    const time = section(text, 'Gate time');
    expect(time).toContain('| gate | 3 | 180 s |');
    expect(time).toContain('| merge-approved | 3 | ≥2 s |');
    expect(time).toContain('| release-gate | 1 | 0.5 s |');
    expect(time).toContain('| gate | #20 | pass | 90 s |');
    const handed = section(text, 'Hand-overs and set-asides');
    expect(handed).toContain('| deliver.merge-risk | 1 | 0 | #21 |');
  });

  it('writes n/a for a run without the new event fields', () => {
    const text = report();
    expect(section(text, 'Fix rounds')).toContain('| #12 | 1 |');
    expect(section(text, 'Red CI after a green gate')).toContain('| #12 | n/a |');
    expect(section(text, 'Gate time')).toContain('| n/a | n/a | n/a |');
    expect(section(text, 'Hand-overs and set-asides')).toContain(
      '| deliver.needs-decision | 0 | 1 | #13 |',
    );
    const bare = renderReport(
      [{ seq: 1, type: 'deliver.aside', deliver: { issue: 3, class: 'failed' } }],
      'r',
    );
    expect(section(bare, 'Hand-overs and set-asides')).toContain('| n/a | 0 | 1 | #3 |');
    expect(section(bare, 'Fix rounds')).toContain('Distribution: n/a.');
  });
});
