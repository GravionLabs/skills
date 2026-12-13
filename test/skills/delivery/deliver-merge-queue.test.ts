// The merge queue of the base (#1621): the GitHub tracker over a fake `gh`, and which issue of a run holds the queue.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queuedIssue } from '../../../skills/delivery/deliver/scripts/leaf-events.mts';
import { create } from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { createFakeGh } from '../../helpers/fake-gh';

type Answers = {
  /** The rules of the base; a string fails the read with it. */
  rules?: { type: string }[] | string;
  state?: string;
  entry?: boolean;
  /** The last event of the queue on the pull request. */
  event?: { __typename: string; reason?: string; beforeCommit?: { oid: string } };
  /** The log of a job is not readable yet with `gh run view`: its run still runs. */
  runs?: boolean;
  mergeable?: string;
  enqueue?: string;
};
const QUEUE = [{ type: 'merge_queue' }];
const REMOVED = 'RemovedFromMergeQueueEvent';
const PULL = { id: 7, title: 'feat: x', url: 'u', branch: 'feat/1-x' };

describe('the GitHub tracker and the merge queue', () => {
  const oldPath = process.env.PATH;
  let dir: string;
  let fake: ReturnType<typeof createFakeGh>;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'merge-queue-'));
    fake = createFakeGh(
      dir,
      `(call) => {
        const a = JSON.parse(fs.readFileSync(dir + '/answers.json', 'utf8'));
        const text = call.args.join(' ');
        if (text.includes('commits/group1/check-runs')) return { rest: [{ check_runs: [
          { name: 'ok', conclusion: 'success', html_url: 'https://github.com/o/r/actions/runs/1/job/10' },
          { name: 'test', conclusion: 'failure', html_url: 'https://github.com/o/r/actions/runs/1/job/11' },
          { name: 'running', conclusion: null },
        ] }] };
        if (text.includes('commits/group1/status')) return { rest: { statuses: [
          { context: 'ext/ok', state: 'success' },
          { context: 'ext/build', state: 'error', target_url: 'https://ci.test/1' },
        ] } };
        if (text.startsWith('run view')) {
          if (a.runs) throw new Error('run 1 is still in progress');
          return { rest: Array.from({ length: 200 }, (_, i) => 'line ' + i).join('\\n') };
        }
        if (text.includes('actions/jobs/11/logs')) return { rest: 'raw log' };
        if (text.includes('rules/branches')) {
          if (typeof a.rules === 'string') throw new Error(a.rules);
          return { rest: a.rules };
        }
        if (text.includes('enqueuePullRequest')) {
          if (a.enqueue) throw new Error(a.enqueue);
          return {};
        }
        if (text.includes('mergeQueueEntry')) return { repository: { pullRequest: {
          state: a.state, headRefOid: 'abc', mergeQueueEntry: a.entry ? { id: 'E' } : null,
          timelineItems: { nodes: a.event ? [a.event] : [] } } } };
        if (text.includes('defaultBranchRef')) return { rest: 'main' };
        if (text.includes('--json id')) return { rest: 'PR_7' };
        if (text.includes('headRefOid')) return { rest: { state: 'OPEN', mergeable: a.mergeable, headRefOid: 'abc' } };
        if (text.startsWith('pr checks')) return { rest: [{ name: 'ci', bucket: 'pass' }] };
        if (text.includes('/merge')) return { rest: {} };
        throw new Error('HTTP 404');
      }`,
    );
    process.env.PATH = `${fake.bin}${path.delimiter}${oldPath}`;
    // the pauses before a repeat of a failed read pass at once
    vi.stubEnv('DELIVER_TICK_MS', '0');
  });
  afterEach(() => {
    process.env.PATH = oldPath;
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  const tracker = (answers: Answers = {}) => {
    writeFileSync(
      path.join(dir, 'answers.json'),
      JSON.stringify({ rules: QUEUE, state: 'OPEN', mergeable: 'MERGEABLE', ...answers }),
    );
    return create({
      cwd: dir,
      repo: 'o/r',
      base: 'release/next',
      selection: {},
      trustAuthors: false,
    });
  };
  const calls = () => fake.calls().map((c) => c.args.join(' '));
  const puts = () => calls().filter((c) => c.includes('pulls/7/merge'));
  const enqueues = () => calls().filter((c) => c.includes('enqueuePullRequest'));

  it('adds the reviewed commit to the queue and does not merge', () => {
    tracker().merge(PULL, 'abc');
    expect(puts()).toEqual([]);
    expect(enqueues()).toHaveLength(1);
    expect(enqueues()[0]).toContain('expectedHeadOid:$head');
    expect(enqueues()[0]).toMatch(/-f id=PR_7 -f head=abc$/);
  });

  it.each([
    ['without a queue rule', [{ type: 'pull_request' }]],
    ['without readable rulesets', 'gh: Upgrade to GitHub Pro (HTTP 403)'],
  ])('sends the merge call of today %s', (_name, rules) => {
    tracker({ rules }).merge(PULL, 'abc');
    expect(enqueues()).toEqual([]);
    expect(puts()).toEqual([
      'api -X PUT repos/o/r/pulls/7/merge -f merge_method=squash -f commit_title=feat: x (#7) -f sha=abc',
    ]);
  });

  it('neither merges nor queues when the rules cannot be read', () => {
    const t = tracker({ rules: 'gh: Bad Gateway (HTTP 502)' });
    expect(() => t.merge(PULL, 'abc')).toThrow('HTTP 502');
    expect(() => t.gate(PULL)).toThrow();
    expect([...puts(), ...enqueues()]).toEqual([]);
  });

  it('throws the reason when the queue refuses the commit', () => {
    const t = tracker({ enqueue: 'gh: Head oid does not match' });
    expect(() => t.merge(PULL, 'abc')).toThrow('gh: Head oid does not match');
  });

  it.each<[string, Answers, boolean, object]>([
    ['in the queue', { entry: true }, false, { state: 'queued', head: 'abc' }],
    [
      'in the queue although it conflicts by now',
      { entry: true, mergeable: 'CONFLICTING' },
      true,
      { state: 'queued', head: 'abc' },
    ],
    [
      'removed',
      { event: { __typename: REMOVED, reason: 'failed_checks' } },
      true,
      { state: 'removed', detail: 'failed_checks', head: 'abc', cause: 'checks' },
    ],
    [
      'removed for a conflict',
      { event: { __typename: REMOVED, reason: 'merge_conflict' } },
      true,
      { state: 'removed', detail: 'merge_conflict', head: 'abc', cause: 'conflict' },
    ],
    [
      'removed by a person',
      { event: { __typename: REMOVED, reason: 'manual' } },
      true,
      { state: 'removed', detail: 'manual', head: 'abc', cause: 'other' },
    ],
    [
      'removed without a reason',
      { event: { __typename: REMOVED } },
      true,
      { state: 'removed', detail: 'no reason given', head: 'abc', cause: 'other' },
    ],
    [
      'removed in an earlier run',
      { event: { __typename: REMOVED, reason: 'failed_checks' } },
      false,
      { state: 'ready', reported: true, head: 'abc', queue: true },
    ],
    [
      'removed for its merge',
      { event: { __typename: REMOVED, reason: 'MERGE' } },
      true,
      { state: 'queued', head: 'abc' },
    ],
    [
      'added without a visible entry',
      { event: { __typename: 'AddedToMergeQueueEvent' } },
      true,
      { state: 'queued', head: 'abc' },
    ],
    ['merged by the queue', { state: 'MERGED' }, true, { state: 'merged', head: 'abc' }],
  ])('reads a pull request %s', (_name, answers, queued, expected) => {
    expect(tracker(answers).gate(PULL, { queued })).toEqual(expected);
  });

  const group = { __typename: REMOVED, reason: 'failed_checks', beforeCommit: { oid: 'group1' } };
  it('names the red checks of the merge group with the tail of their logs', () => {
    const failed = tracker({ event: group }).queueFailedChecks(PULL);
    expect(failed.map((c) => c.name)).toEqual(['test', 'ext/build']);
    expect(failed[0]!.log.trim().split('\n')).toHaveLength(150);
    expect(failed[0]!.log).toContain('line 199');
    expect(failed[1]!.log).toBe('no job log (https://ci.test/1)');
  });

  it('reads the log of a job whose run still runs', () => {
    expect(tracker({ event: group, runs: true }).queueFailedChecks(PULL)[0]!.log).toContain(
      'raw log',
    );
  });

  it('names no check without a merge group', () => {
    const event = { __typename: REMOVED, reason: 'failed_checks' };
    expect(tracker({ event }).queueFailedChecks(PULL)).toEqual([]);
  });

  it('asks nothing about a queue without the rule', () => {
    expect(tracker({ rules: [] }).gate(PULL)).toEqual({
      state: 'ready',
      reported: true,
      head: 'abc',
    });
    expect(calls().some((c) => c.includes('mergeQueueEntry'))).toBe(false);
  });
});

describe('queuedIssue', () => {
  const merge = (issue: number, seq: number, type = 'step.started') => ({
    type,
    seq,
    task: `issue-${issue}`,
    step: { name: 'merge' },
  });
  const queued = (issue: number, seq: number) => ({
    type: 'deliver.queued',
    seq,
    deliver: { repo: 'o/r', issue, head: 'abc' },
  });
  const of = (events: object[], issue = 2, repo = 'o/r') =>
    queuedIssue(events as never, issue, repo);

  it('names another issue whose merge step is in the queue', () => {
    expect(of([merge(1, 1), queued(1, 2)])).toBe(1);
  });
  it.each([
    ['the issue itself', [merge(2, 1), queued(2, 2)]],
    ['an issue that only merges', [merge(1, 1)]],
    ['an ended merge', [merge(1, 1), queued(1, 2), merge(1, 3, 'step.finished')]],
    ['a queue entry of an earlier merge step', [queued(1, 1), merge(1, 2)]],
  ])('names nothing for %s', (_name, events) => {
    expect(of(events)).toBeUndefined();
  });
  it('names nothing of another repository', () => {
    expect(of([merge(1, 1), queued(1, 2)], 2, 'o/other')).toBeUndefined();
  });
});
