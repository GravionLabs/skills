// deliver-lead: the tree flow drives the leaf flow of one leaf of a Feature, Epic or milestone at a time (#1311).
// `treeStep` runs in-process over the fake tracker of the loop tests, read anew on every call; the scripted host of
// the leaf tests runs the implementers and reviewers, and the real gates merge and close each leaf.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type Action,
  BACKOFF_S,
  GATES,
  RETRY_LIMIT_S,
  SESSION_BUDGET_S,
  type StepResult,
} from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import {
  CLOSE_WAIT_S,
  type TreeAction,
  type TreeInput,
  type TreeReport,
  treeStep,
} from '../../../skills/delivery/deliver-lead/scripts/tree.mts';
import { uuid7 } from '../../../skills/delivery/deliver/scripts/events.mts';
import { releaseGate } from '../../../skills/delivery/deliver/scripts/gates/release-gate.mts';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';
import { type ProfileEvent, profileValidator } from '../../helpers/agent-events-profile.ts';
import { type HostScenario, runLead } from './deliver-lead/fake-host.mts';
import { type FakeIssue, type Scenario, create } from './deliver/tracker/fake.mts';

const root = path.resolve(__dirname, '../../..');
const stepScript = path.join(root, 'skills/delivery/deliver-lead/scripts/step.mts');
const trackers = path.resolve(__dirname, 'deliver/tracker');
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);

const work = (number: number, extra: Partial<FakeIssue> = {}): FakeIssue => ({
  number,
  title: `[PBI] item ${number}`,
  labels: ['pbi'],
  ...extra,
});
const parent = (
  kind: 'Objective' | 'Epic' | 'Feature',
  number: number,
  subIssues: number[],
  extra: Partial<FakeIssue> = {},
): FakeIssue => ({
  number,
  title: `[${kind}] ${number}`,
  labels: [kind.toLowerCase()],
  subIssues,
  ...extra,
});

// Epic #2 -> Feature #4 (three PBIs and a Bug, delivered 13, 15, 14, 12), Feature #5 (#21); Feature #6 (#31 held,
// #32 blocked by it, #33); M001 holds Features #4 and #5
const ISSUES: FakeIssue[] = [
  parent('Objective', 1, [2]),
  parent('Epic', 2, [4, 5]),
  parent('Feature', 4, [12, 13, 14, 15], { milestone: 'M001' }),
  parent('Feature', 5, [21], { milestone: 'M001' }),
  parent('Feature', 6, [31, 32, 33]),
  work(12, { blockedBy: [14] }),
  work(13, { body: 'Tier: strong — hard' }),
  work(14, { blockedBy: [15] }),
  work(15, { title: '[Bug] item 15', labels: ['bug'], blockedBy: [13] }),
  work(21, { blockedBy: [12] }),
  work(31, { labels: ['pbi', 'needs-decision'] }),
  work(32, { blockedBy: [31] }),
  work(33),
];

let dir: string;
let repo: string;
let fakeDir: string;
let events: string;
const cwd = process.cwd();
const saved = { ...process.env };

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'deliver-lead-tree-'));
  const origin = path.join(dir, 'origin.git');
  repo = path.join(dir, 'repo');
  fakeDir = path.join(dir, 'fake');
  events = path.join(dir, 'events');
  mkdirSync(fakeDir);
  const git = (at: string, ...args: string[]) =>
    execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const seed = path.join(dir, 'seed');
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', seed]);
  git(seed, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(seed, 'push', '-q', origin, 'main', 'main:release/next');
  execFileSync('git', ['clone', '-q', '--branch', 'release/next', origin, repo]);
  Object.assign(process.env, {
    FAKE_DIR: fakeDir,
    DELIVER_TRACKER_DIR: trackers,
    DELIVER_TICK_MS: '1',
    AGENT_EVENTS_DIR: events,
  });
  // the guard and merge-approved CLIs judge the checkout of the working directory
  process.chdir(repo);
});
afterAll(() => {
  process.chdir(cwd);
  process.env = saved;
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  for (const name of readdirSync(fakeDir)) rmSync(path.join(fakeDir, name), { force: true });
  // the risk levels of earlier runs count for an issue
  rmSync(path.join(repo, '.git/deliver'), { recursive: true, force: true });
  scenario({});
});

/** Nothing but the leaf flow closes a merged leaf, unless `extra` says otherwise. */
function scenario(extra: Partial<Scenario>, issues: FakeIssue[] = ISSUES) {
  const value: Scenario = {
    items: [],
    repositories: {
      'fake/repo': { issues, milestones: [{ title: 'M001', closed: false }] },
    },
    closingAutomation: false,
    recordsMerges: true,
    ...extra,
  };
  writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify(value));
}
const read = (): Scenario => JSON.parse(readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8'));
/** What a person does to the tracker. */
function change(number: number, extra: Partial<FakeIssue>) {
  const value = read();
  const issue = value.repositories!['fake/repo']!.issues!.find((i) => i.number === number)!;
  Object.assign(issue, extra);
  writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify(value));
}
const close = (number: number) => change(number, { state: 'closed' });
const mergedBefore = (number: number) =>
  writeFileSync(
    path.join(fakeDir, 'scenario.json'),
    JSON.stringify({ ...read(), mergedBefore: [number] }),
  );

type Start = Extract<Action, { do: 'start-worker' }>;

/** A tree lead of one run: its own clock and the step with a fresh tracker per call. */
function treeLead(ref: string, options: Partial<TreeInput> = {}) {
  const run = options.run ?? uuid7();
  const clock = { now: Date.parse('2026-11-28T12:00:00Z') };
  const gateCalls: string[] = [];
  const tracker = (base: string) =>
    create({
      cwd: repo,
      base,
      selection: ref.startsWith('M') ? { milestone: ref } : {},
      trustAuthors: false,
    });
  const step = (result?: StepResult, resume = false) => {
    // as step.mts: one tracker per call, also for pull requests into the base
    const own = tracker('release/next');
    return treeStep({
      tracker: own,
      trackerAt: (base) => (base === 'release/next' ? own : tracker(base)),
      events,
      ref,
      run,
      result,
      resume,
      cwd: repo,
      layers: [],
      now: () => clock.now,
      gates: {
        releaseGate: (input) => {
          gateCalls.push(input.milestone);
          return releaseGate(input);
        },
      },
      ...options,
    });
  };
  const file = path.join(events, `${run}.jsonl`);
  const written = (): ProfileEvent[] =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  return { run, clock, step, written, gateCalls };
}

/**
 * Runs a tree lead until it ends (or for `max` actions): the host does what `hosts` says for the issue of a worker.
 * Each action is asked twice and must not change nor write.
 */
async function drive(
  lead: ReturnType<typeof treeLead>,
  hosts: Record<number, HostScenario> = {},
  {
    max = 60,
    resume = false,
    prefix = '',
    pick,
  }: { max?: number; resume?: boolean; prefix?: string; pick?: (handles: string[]) => string } = {},
) {
  const actions: TreeAction[] = [];
  let first = resume;
  try {
    const out = await runLead(
      (result) => {
        const resumed = first;
        first = false;
        return lead.step(result, resumed) as Promise<Action>;
      },
      {
        fakeDir,
        scenario: (issue) => hosts[issue] ?? {},
        max,
        prefix,
        pick,
        onWait: (timeout) => {
          lead.clock.now += timeout * 1000;
        },
      },
      async (action, again) => {
        actions.push(action as TreeAction);
        const count = lead.written().length;
        expect(await again()).toEqual(action);
        expect(lead.written()).toHaveLength(count);
      },
    );
    return { actions, report: out.report as unknown as TreeReport };
  } catch (error) {
    if (!String(error).includes(`no end after ${max} actions`)) throw error;
    return { actions, report: undefined as unknown as TreeReport };
  }
}

const lines = (name: string): Record<string, unknown>[] => {
  const file = path.join(fakeDir, name);
  return existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
};
/** The issues the tracker was told to close. */
const closes = () => lines('closes.jsonl').map((line) => line.id);
const merges = () => lines('merges.jsonl').map((line) => Number(line.pull) - 100);
const featureStates = (report: TreeReport) =>
  report.features.map((f) => [f.number, f.closed, f.reason]);
const CLOSED_HERE = 'closed by the tree flow: all its sub-issues are closed';
const BY_SCRIPT = 'merged by the step script (gate merge-approved: pass)';
/** A leaf whose implementer opens no pull request: its leaf flow ends without a merge. */
const NO_PULL: HostScenario = { implementer: { noPull: true } };

const starts = (actions: TreeAction[]) => actions.filter((a) => a.do === 'start-worker') as Start[];
const names = (actions: TreeAction[]) => starts(actions).map((a) => a.name);
const held = (report: TreeReport) => report.waiting.map((l) => [l.number, l.reason]);
const numbers = (report: TreeReport) => report.delivered.map((l) => l.number);
const steps = (...issues: number[]) =>
  issues.flatMap((nr) => [`issue-${nr}-implement`, `issue-${nr}-review-1`]);

describe('treeStep', () => {
  it('delivers three PBIs and a Bug of a Feature in blocked-by order through their leaf flows', async () => {
    const lead = treeLead('4');
    const out = await drive(lead);
    // no lead per leaf: the first action is the implementer of the first ready leaf
    expect(out.actions[0]).toMatchObject({
      do: 'start-worker',
      role: 'implementer',
      name: 'issue-13-implement',
      base: 'release/next',
      model: 'opus',
    });
    expect(starts(out.actions)[0]!.brief).toContain('`/deliver 13 --base release/next`');
    expect(names(out.actions)).toEqual(steps(13, 15, 14, 12));
    expect(merges()).toEqual([13, 15, 14, 12]);
    expect(out.report).toMatchObject({
      ref: '4',
      outcome: 'done',
      reason: 'no open PBI or Bug below 4',
      waiting: [],
    });
    expect(out.report.delivered).toEqual(
      [13, 15, 14, 12].map((nr) => ({
        repo: 'fake/repo',
        number: nr,
        title: ISSUES.find((i) => i.number === nr)!.title,
        pr: `https://example.test/pull/${100 + nr}`,
        reason: BY_SCRIPT,
      })),
    );
    expect(featureStates(out.report)).toEqual([[4, true, CLOSED_HERE]]);
    expect(closes()).toEqual([13, 15, 14, 12, 4]);
    expect(lead.gateCalls).toEqual([]);
    const written = lead.written();
    profile.expectRun(written);
    // the events of a leaf task are those of its leaf flow alone
    const leaf = written.filter((e) => e.task === 'issue-13');
    expect(leaf.filter((e) => e.type === 'task.started')).toHaveLength(1);
    expect(leaf.filter((e) => e.type === 'task.finished')).toHaveLength(1);
    expect(
      written.filter((e) => e.type === 'deliver.worker').map((e) => (e.deliver as any).role),
    ).toEqual(Array(4).fill(['implementer', 'reviewer']).flat());
    // a repeated call and a new lead of the run give the same report and close nothing twice
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    expect(await lead.step(undefined, true)).toMatchObject({
      do: 'end',
      report: { features: [{ number: 4, closed: true, reason: 'closed' }] },
    });
    expect(closes()).toEqual([13, 15, 14, 12, 4]);
  });

  it('names a leaf that ends without a merge with its own reason and goes on', async () => {
    change(14, { blockedBy: [] });
    const lead = treeLead('4');
    const out = await drive(lead, { 13: NO_PULL });
    expect(numbers(out.report)).toEqual([14, 12]);
    const own = lead.written().find((e) => e.task === 'issue-13' && e.type === 'task.finished')!;
    expect(own.text).toBe('session ended without a pull request');
    expect(held(out.report)).toContainEqual([13, own.text]);
    expect(out.report.outcome).toBe('held');
    // #15 waits for #13, which is not started again
    expect(names(out.actions).filter((name) => name.startsWith('issue-13-'))).toHaveLength(1);
    expect(held(out.report).map(([nr]) => nr)).toContain(15);
  });

  it('ends with a blocked leaf and what it blocks under waiting', async () => {
    const out = await drive(treeLead('6'));
    expect(names(out.actions)).toEqual(steps(33));
    expect(numbers(out.report)).toEqual([33]);
    expect(held(out.report)).toEqual([
      [31, 'needs-decision'],
      [32, 'blocked by fake/repo#31'],
    ]);
    expect(featureStates(out.report)).toEqual([[6, false, 'open sub-issues: #31, #32']]);
  });

  it('holds a leaf in agent:handover and starts nothing for it', async () => {
    change(33, { labels: ['pbi', 'agent:handover'] });
    const out = await drive(treeLead('6'));
    expect(starts(out.actions)).toEqual([]);
    expect(held(out.report)).toContainEqual([33, 'handed over (agent:handover): a person decides']);
  });

  describe('deliver.parallel 2 (#1316)', () => {
    const TWO = { config: { deliver: { parallel: 2 } } };
    /** The worker started last answers first. */
    const last = (handles: string[]) => handles.at(-1)!;
    // #13 and #14 are ready from the start
    beforeEach(() => change(14, { blockedBy: [] }));

    /** The lead up to its first wait: both implementers run, #14 `later` seconds after #13. */
    async function bothRunning(options: Partial<TreeInput> = {}, later = 0) {
      const lead = treeLead('4', { ...TWO, ...options });
      const a = (await lead.step()) as Start;
      const b = (await lead.step({ handle: 'a', name: a.name })) as Start;
      lead.clock.now += later * 1000;
      const wait = await lead.step({ handle: 'b', name: b.name });
      return { lead, a, b, wait };
    }

    it('starts both implementers before the first wait, which names both handles', async () => {
      const { a, b, wait } = await bothRunning();
      expect([a.name, b.name]).toEqual(['issue-13-implement', 'issue-14-implement']);
      // timeout: the wait of the action, not a test timeout
      expect(wait).toEqual({ do: 'wait-any', handles: ['a', 'b'], timeout: SESSION_BUDGET_S });
    });

    it('gives results out of order to their leaves and fills a freed slot', async () => {
      const lead = treeLead('4', TWO);
      const out = await drive(lead, {}, { pick: last });
      expect(out.report).toMatchObject({ outcome: 'done', waiting: [] });
      expect(merges().slice(0, 1)).toEqual([14]);
      expect(merges().sort()).toEqual([12, 13, 14, 15]);
      // #12 waits only for #14: it starts while #13 still runs
      const events = lead.written();
      const seq = (type: string, task: string) =>
        events.find((e) => e.type === type && e.task === task)!.seq as number;
      expect(seq('task.started', 'issue-12')).toBeLessThan(seq('task.finished', 'issue-13'));
      expect(seq('task.started', 'issue-12')).toBeGreaterThan(seq('task.finished', 'issue-14'));
      profile.expectRun(events);
    });

    it.each([
      ['a state', { handle: 'x', state: 'done' as const }],
      ['a report', { handle: 'x', report: 'done' }],
      ['a timeout', { handle: 'x', state: 'timeout' as const }],
    ])('throws for %s of an unknown handle', async (_, result) => {
      const { lead } = await bothRunning();
      const count = lead.written().length;
      await expect(lead.step(result)).rejects.toThrow('unknown handle: x');
      expect(lead.written()).toHaveLength(count);
    });

    it('ends only the leaf whose own time is over on a timeout', async () => {
      const { lead, wait } = await bothRunning({}, 1000);
      // the shortest of both
      // timeout: the wait of the action, not a test timeout
      expect(wait).toMatchObject({ handles: ['a', 'b'], timeout: SESSION_BUDGET_S - 1000 });
      lead.clock.now += (SESSION_BUDGET_S - 1000) * 1000;
      const after = await lead.step({ state: 'timeout' });
      const finished = lead.written().filter((e) => e.type === 'task.finished');
      expect(finished.map((e) => [e.task, e.text])).toEqual([['issue-13', 'session timeout']]);
      // the free slot is filled: nothing else is ready, as #15 waits for #13
      // timeout: the wait of the action, not a test timeout
      expect(after).toEqual({ do: 'wait-any', handles: ['b'], timeout: 1000 });
    });

    it('ends no leaf past its time on the result of another', async () => {
      const { lead } = await bothRunning();
      lead.clock.now += SESSION_BUDGET_S * 1000;
      await lead.step({ handle: 'b', state: 'done', report: 'done' });
      const finished = lead.written().filter((e) => e.type === 'task.finished');
      expect(finished.map((e) => e.task)).toEqual(['issue-14']);
    });

    it('starts no merge while the merge of another leaf has not ended', async () => {
      let checks: 'run' | 'done' = 'run';
      const options: Partial<TreeInput> = {
        ...TWO,
        leafGates: {
          mergeApproved: async (args) =>
            checks === 'run'
              ? { result: 'retry', reason: 'checks run', evidence: {} }
              : GATES.mergeApproved(args),
        },
      };
      const lead = treeLead('4', options);
      const held = await drive(lead, {}, { max: 14 });
      const merge = () => lead.written().filter((e) => (e.step as any)?.name === 'merge');
      expect(merge()).toHaveLength(1);
      expect(held.actions.at(-1)).toMatchObject({ do: 'wait-any', handles: [] });
      expect((held.actions.at(-1) as { why: string }).why).toMatch(/waits for the merge of #1[34]/);
      checks = 'done';
      const out = await drive(lead);
      expect(out.report).toMatchObject({ outcome: 'done', waiting: [] });
      // every merge step ends before the next one starts
      expect(merge().map((e) => e.type)).toEqual(
        Array(4).fill(['step.started', 'step.finished']).flat(),
      );
    });

    it('resumes both leaves in flight and merges none twice', async () => {
      const { lead: before } = await bothRunning();
      const after = treeLead('4', { ...TWO, run: before.run });
      const out = await drive(after, {}, { resume: true, prefix: 'new-' });
      expect(names(out.actions).slice(0, 2)).toEqual([
        'issue-13-implement-try-2',
        'issue-14-implement-try-2',
      ]);
      expect(merges().sort()).toEqual([12, 13, 14, 15]);
      expect(out.report).toMatchObject({ outcome: 'done', waiting: [] });
      profile.expectRun(after.written());
    });

    it('starts no further leaf after a refused start while the other goes on', async () => {
      const lead = treeLead('4', TWO);
      const a = (await lead.step()) as Start;
      const b = (await lead.step({ handle: 'a', name: a.name })) as Start;
      const refusal = { name: b.name, error: 'declined' };
      const wait = await lead.step(refusal);
      expect(wait).toMatchObject({ do: 'wait-any', handles: ['a'] });
      expect(await lead.step(refusal)).toEqual(wait);
    });
  });

  it('walks an Epic flat and runs release-gate once when the tree of a milestone is done', async () => {
    const lead = treeLead('M001');
    const out = await drive(lead);
    expect(names(out.actions)).toEqual(steps(13, 15, 14, 12, 21));
    expect(closes().filter((id) => id === 4 || id === 5)).toEqual([4, 5]);
    expect(lead.gateCalls).toEqual(['M001']);
    expect(out.report.release).toEqual({
      result: 'pass',
      reason: 'M001 is ready for its release pull request',
      retroCommand: '/retro --milestone M001 --post',
    });
    // a repeated call and a new lead of the run take the recorded result
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    const resumed = await lead.step(undefined, true);
    expect(resumed).toMatchObject({ do: 'end', report: { release: out.report.release } });
    expect(lead.gateCalls).toEqual(['M001']);
    profile.expectRun(lead.written());
  });

  it('runs no release-gate while a leaf of the milestone is held', async () => {
    [12, 13, 14, 15].forEach(close);
    change(21, { labels: ['pbi', 'interactive'] });
    const lead = treeLead('M001');
    const out = await drive(lead);
    expect(held(out.report)).toEqual([[21, 'interactive']]);
    expect(out.report.release).toBeUndefined();
    expect(lead.gateCalls).toEqual([]);
  });

  describe('a delivered Feature (#1260)', () => {
    beforeEach(() => [12, 13, 14, 15].forEach(close));

    it('is closed by a run that finds every sub-issue closed already', async () => {
      const end = (await treeLead('4').step()) as { report: TreeReport };
      expect(featureStates(end.report)).toEqual([[4, true, CLOSED_HERE]]);
      expect(closes()).toEqual([4]);
    });

    it('stays open with an open sub-issue that is no leaf', async () => {
      scenario({}, [
        parent('Feature', 4, [12, 16]),
        work(12, { state: 'closed' }),
        { number: 16, title: '[Spike] item 16', labels: [] },
      ]);
      const out = await drive(treeLead('4'));
      expect(featureStates(out.report)).toEqual([[4, false, 'open sub-issues: #16']]);
      expect(closes()).toEqual([]);
    });

    it.each([
      ['automation runs', { closingAutomation: true }, {}, 'left to the repository'],
      [
        'the base is the default branch',
        {},
        { config: { deliver: { base: 'main' } } },
        'left to the repository',
      ],
      ['the workflows cannot be read', { closingAutomation: 'throw' }, {}, 'cannot be read'],
      ['the tracker refuses', { closeFails: true }, {}, 'not closed: HTTP 403'],
    ] as const)('is not closed when %s', async (_, extra, options, reason) => {
      scenario(extra);
      [12, 13, 14, 15].forEach(close);
      const out = await drive(treeLead('4', options));
      expect(out.report).toMatchObject({ outcome: 'done', features: [{ closed: false }] });
      expect(out.report.features[0]!.reason).toContain(reason);
      expect(closes()).toEqual([]);
    });
  });

  // 5: the implementer of #15 starts; 6: it runs; 7: its review starts
  it.each([5, 6, 7])(
    'resumes mid-tree after %i actions: the leaf in flight goes on, no leaf merges twice',
    async (max) => {
      const before = treeLead('4');
      const first = await drive(before, {}, { max });
      expect(names(first.actions).at(-1)).toMatch(/^issue-15-/);
      const after = treeLead('4', { run: before.run });
      const out = await drive(after, {}, { resume: true, prefix: 'new-' });
      expect(names(out.actions)[0]).toMatch(/^issue-15-/);
      for (const action of out.actions)
        if (action.do === 'wait-any')
          for (const handle of action.handles) expect(handle).toMatch(/^new-/);
      expect(out.report).toMatchObject({ outcome: 'done', waiting: [] });
      expect(numbers(out.report)).toEqual([13, 15, 14, 12]);
      expect(merges()).toEqual([13, 15, 14, 12]);
      profile.expectRun(after.written());
    },
  );

  it.each([
    ['not_planned', 'dropped'],
    ['completed', 'delivered'],
  ] as const)(
    'runs no leaf flow for a leaf closed as %s before the resume: %s',
    async (stateReason, as) => {
      const before = treeLead('6');
      await before.step();
      change(33, { state: 'closed', stateReason });
      const end = (await before.step(undefined, true)) as { do: string; report: TreeReport };
      expect(end.do).toBe('end');
      expect(numbers(end.report)).toEqual(as === 'delivered' ? [33] : []);
      expect(held(end.report).map(([nr]) => nr)).toEqual([31, 32]);
    },
  );

  it('resumes a leaf an earlier run left in an agent:* stage', async () => {
    change(33, { labels: ['pbi', 'agent:implementing'] });
    const first = await treeLead('6').step();
    expect(first).toMatchObject({ do: 'start-worker', name: 'issue-33-implement' });
  });

  it('starts no other leaf after a refused start, and starts it again on resume (#1309)', async () => {
    change(14, { blockedBy: [] });
    const lead = treeLead('4');
    const first = (await lead.step()) as Start;
    const refused = { name: first.name, error: 'declined' };
    const end = (await lead.step(refused)) as { do: string; report: TreeReport };
    const reason = 'the implementer did not start: declined';
    expect(end).toMatchObject({ do: 'end', report: { outcome: 'held', reason } });
    expect(held(end.report)).toEqual([[13, reason]]);
    expect(await lead.step(refused)).toEqual(end);
    expect(await lead.step(undefined, true)).toMatchObject({ name: 'issue-13-implement' });
  });

  it('waits for a merged leaf to be closed before what it blocks starts', async () => {
    scenario({ closingAutomation: true });
    const lead = treeLead('4');
    const out = await drive(lead, {}, { max: 5 });
    const wait = out.actions.at(-1)!;
    expect(wait).toMatchObject({ do: 'wait-any', handles: [], why: 'merged, still open: #13' });
    close(13);
    expect(await lead.step({ state: 'timeout' })).toMatchObject({ name: 'issue-15-implement' });
  });

  it.each([
    ['nothing else closes it', {}, CLOSE_WAIT_S],
    ['the repository closes merged issues', { closingAutomation: true }, RETRY_LIMIT_S],
    ['the workflows cannot be read', { closingAutomation: 'throw' as const }, RETRY_LIMIT_S],
  ])('ends when a merged leaf stays open and %s', async (_, extra, limit) => {
    scenario(extra);
    mergedBefore(13);
    const out = await drive(treeLead('4'));
    expect(starts(out.actions)).toEqual([]);
    expect(held(out.report)).toContainEqual([13, 'merged, the issue is still open']);
    const waited = out.actions.reduce((sum, a) => sum + (a.do === 'wait-any' ? a.timeout : 0), 0);
    expect(waited).toBeGreaterThanOrEqual(limit);
    expect(waited).toBeLessThan(limit + BACKOFF_S.max);
  });

  it.each([
    ['an Objective', '1', {}],
    ['a PBI', '12', {}],
    ['an unknown milestone', 'M009', {}],
    ['no reference', 'next', {}],
    ['deliver.parallel 0', '4', { config: { deliver: { parallel: 0 } } }],
  ])('refuses %s', async (_, ref, options) => {
    const lead = treeLead(ref, options);
    await expect(lead.step()).rejects.toThrow();
    expect(lead.written()).toEqual([]);
  });

  it('refuses the run of another tree', async () => {
    const lead = treeLead('4');
    await lead.step();
    await expect(treeLead('6', { run: lead.run }).step()).rejects.toThrow(/leads 4, not 6/);
  });
});

describe('step.mts tree', () => {
  it('prints the action of a Feature and a milestone, and usage for a PBI', async () => {
    const config = path.join(repo, '.agents');
    mkdirSync(config);
    writeFileSync(
      path.join(config, 'config.json'),
      JSON.stringify({ deliver: { tracker: 'fake' } }),
    );
    const env = { ...process.env };
    for (const ref of ['4', 'M001']) {
      const out = execFileSync(process.execPath, [stepScript, 'tree', ref, '--run', uuid7()], {
        cwd: repo,
        env,
        encoding: 'utf8',
      });
      expect(JSON.parse(out)).toMatchObject({ do: 'start-worker', name: 'issue-13-implement' });
    }
    await expect(
      runGate(stepScript, ['tree', '12', '--run', uuid7()], { cwd: repo, env }),
    ).resolves.toMatchObject({ result: 'usage' });
    rmSync(config, { recursive: true });
  });
});
