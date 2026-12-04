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
  SESSION_BUDGET_S,
  type StepResult,
} from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import {
  type TreeAction,
  type TreeInput,
  type TreeReport,
  retroMode,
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
  // the run folders of the cases before
  rmSync(path.join(repo, '.git/deliver'), { recursive: true, force: true });
  scenario({});
});

function scenario(extra: Partial<Scenario>, issues: FakeIssue[] = ISSUES) {
  const value: Scenario = {
    items: [],
    repositories: {
      'fake/repo': { issues, milestones: [{ title: 'M001', closed: false }] },
    },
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
function treeLead(
  ref: string,
  options: Partial<TreeInput> = {},
  { requireReady = false }: { requireReady?: boolean } = {},
) {
  const run = options.run ?? uuid7();
  const clock = { now: Date.parse('2026-11-28T12:00:00Z') };
  const gateCalls: string[] = [];
  const tracker = (base: string) =>
    create({
      cwd: repo,
      base,
      selection: ref.startsWith('M') ? { milestone: ref } : {},
      trustAuthors: false,
      requireReady,
    });
  const step = (result?: StepResult) => {
    // as step.mts: one tracker per call, also for pull requests into the base
    const own = tracker('release/next');
    return treeStep({
      tracker: own,
      trackerAt: (base) => (base === 'release/next' ? own : tracker(base)),
      events,
      ref,
      run,
      result,
      cwd: repo,
      layers: [],
      now: () => clock.now,
      gates: {
        releaseGate: (input) => {
          gateCalls.push(input.milestone);
          return releaseGate(input);
        },
      },
      report: true,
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
    prefix = '',
    pick,
  }: { max?: number; prefix?: string; pick?: (handles: string[]) => string } = {},
) {
  const actions: TreeAction[] = [];
  try {
    const out = await runLead(
      (result) => lead.step(result) as Promise<Action>,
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
  issues.flatMap((nr) => [`#${nr} implement`, `#${nr} review 1`]);

describe('treeStep', () => {
  it('delivers three PBIs and a Bug of a Feature in blocked-by order through their leaf flows', async () => {
    const lead = treeLead('4');
    const out = await drive(lead);
    // no lead per leaf: the first action is the implementer of the first ready leaf
    expect(out.actions[0]).toMatchObject({
      do: 'start-worker',
      role: 'implementer',
      name: '#13 implement',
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
    // report.md of the run: a flow per leaf, named in the final report (#1367)
    const file = out.report.runReport!;
    expect(path.basename(file)).toBe('report.md');
    const text = readFileSync(file, 'utf8');
    for (const nr of [12, 13, 14, 15]) expect(text).toContain(`## #${nr}`);
    // the events of a leaf task are those of its leaf flow alone
    const leaf = written.filter((e) => e.task === 'issue-13');
    expect(leaf.filter((e) => e.type === 'task.started')).toHaveLength(1);
    expect(leaf.filter((e) => e.type === 'task.finished')).toHaveLength(1);
    expect(
      written.filter((e) => e.type === 'deliver.worker').map((e) => (e.deliver as any).role),
    ).toEqual(Array(4).fill(['implementer', 'reviewer']).flat());
    // a repeated call gives the same report and closes nothing twice
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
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
    // the class of the end per waiting leaf; a blocked leaf had no end
    expect(out.report.waiting.find((l) => l.number === 13)).toHaveProperty('class', 'failed');
    expect(out.report.waiting.find((l) => l.number === 15)).not.toHaveProperty('class');
    expect(out.report.outcome).toBe('held');
    // #15 waits for #13, which is not started again
    expect(names(out.actions).filter((name) => name.startsWith('#13 '))).toHaveLength(1);
    expect(held(out.report).map(([nr]) => nr)).toContain(15);
    // #1364: the worker of the leaf that ended without a merge stays open and the report lists it
    expect(out.report.open).toEqual([
      { issue: 13, name: '#13 implement', handle: expect.any(String) },
    ]);
    expect(out.actions.flatMap((a) => a.close ?? [])).not.toContain(out.report.open![0]!.handle);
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

  it('names an unready leaf with its reason under waiting and starts no worker for it (#1372)', async () => {
    change(33, { ready: 'changed' });
    change(31, { ready: 'marked' });
    const out = await drive(treeLead('6', {}, { requireReady: true }));
    expect(out.actions.filter((a) => a.do === 'start-worker')).toEqual([]);
    expect(held(out.report)).toContainEqual([33, 'not ready: changed since its acceptance']);
  });

  it('names every succeeded worker of the leaves in a close and leaves none open (#1364)', async () => {
    const out = await drive(treeLead('4'));
    const started = out.actions.filter((a) => a.do === 'start-worker').length;
    const closed = out.actions.flatMap((a) => a.close ?? []);
    expect(started).toBe(8);
    expect(closed).toHaveLength(8);
    expect(new Set(closed).size).toBe(8);
    expect(out.report).not.toHaveProperty('open');
    // the last action, the end, closes the reviewer of the last leaf
    expect(out.actions.at(-1)).toMatchObject({ do: 'end', close: [expect.any(String)] });
  });

  describe('progress (#1363)', () => {
    const counts = (lead: ReturnType<typeof treeLead>) =>
      lead
        .written()
        .filter((e) => e.type === 'progress')
        .map((e) => [e.done, e.total]);

    it('counts the leaves taken and ended against all leaves, held ones included', async () => {
      const lead = treeLead('6');
      const out = await drive(lead);
      expect(numbers(out.report)).toEqual([33]);
      // #31 is held, #32 blocked by it: total stays 3, only #33 ends
      expect(counts(lead)).toEqual([
        [0, 3],
        [1, 3],
      ]);
      expect(lead.written().find((e) => e.type === 'progress')).toMatchObject({ label: 'PBIs' });
      profile.expectRun(lead.written());
      // a repeated call writes nothing
      await lead.step();
      expect(counts(lead)).toHaveLength(2);
    });

    it('reads the total again when the tree grows during the run', async () => {
      const lead = treeLead('4');
      // a person adds a leaf below the Feature after the first action (and its repeat) of the lead
      const step = lead.step;
      let calls = 0;
      lead.step = async (result) => {
        const action = await step(result);
        if (++calls === 2) {
          const value = read();
          const issues = value.repositories!['fake/repo']!.issues!;
          issues.push(work(16));
          issues.find((i) => i.number === 4)!.subIssues!.push(16);
          writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify(value));
        }
        return action;
      };
      const out = await drive(lead);
      expect(numbers(out.report)).toHaveLength(5);
      const found = counts(lead);
      expect(found.slice(0, 2)).toEqual([
        [0, 4],
        [0, 5],
      ]);
      expect(found.at(-1)).toEqual([5, 5]);
      expect(found.map(([done]) => done)).toEqual([0, 0, 1, 2, 3, 4, 5]);
    });
  });

  it('holds a leaf in agent:handover with an open pull request and starts nothing for it', async () => {
    change(33, { labels: ['pbi', 'agent:handover'] });
    writeFileSync(path.join(fakeDir, 'pr-33'), '');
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
      expect([a.name, b.name]).toEqual(['#13 implement', '#14 implement']);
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

    it('a new run starts both leaves in flight from the tracker and merges none twice', async () => {
      await bothRunning();
      const after = treeLead('4', TWO);
      const out = await drive(after, {}, { prefix: 'new-' });
      expect(names(out.actions).slice(0, 2)).toEqual(['#13 implement', '#14 implement']);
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
    // the retro is off by default (#1456)
    expect(out.report.retro).toBeUndefined();
    // a repeated call takes the recorded result
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    expect(lead.gateCalls).toEqual(['M001']);
    profile.expectRun(lead.written());
  });

  describe('retro (#1368)', () => {
    const retroOf = async (ref: string, options: Partial<TreeInput> = {}) => {
      const lead = treeLead(ref, options);
      return (await drive(lead)).report;
    };
    const off = { config: { deliver: { retro: 'off' } } };
    const always = { config: { deliver: { retro: 'always' } } };

    it('resolves the mode: the flag wins, then deliver.retro, default off', () => {
      expect(retroMode(undefined, undefined)).toBe('off');
      expect(retroMode(undefined, { enabled: false })).toBe('off');
      expect(retroMode(undefined, 'milestone')).toBe('milestone');
      expect(retroMode(undefined, 'off')).toBe('off');
      expect(retroMode(undefined, 'always')).toBe('always');
      expect(retroMode(true, 'off')).toBe('always');
      expect(() => retroMode(undefined, 'sometimes')).toThrow(/deliver.retro is one of/);
    });

    it('ends a Feature run without a retro or release line by default and with off', async () => {
      for (const options of [{}, off]) {
        const report = await retroOf('4', options);
        expect(report.retro).toBeUndefined();
        expect(report.release).toBeUndefined();
      }
    });

    it.each([
      ['deliver.retro always', always],
      ['--retro', { retro: true, ...off }],
    ])('runs the retro of a Feature run with %s', async (_, options) => {
      const report = await retroOf('4', options);
      expect(report.retro?.command).toMatch(/^\/retro --run \S+ --issue 4 --post$/);
      expect(report.release).toBeUndefined();
    });

    it('runs the retro of an Epic run with always', async () => {
      const epic = (await retroOf('2', always)).retro?.command;
      expect(epic).toMatch(/^\/retro --run \S+ --issue 2 --post$/);
    });

    it('names the retro command of a milestone run with off, and runs it otherwise', async () => {
      const named = await retroOf('M001', off);
      expect(named.retro).toBeUndefined();
      expect(named.release?.retroCommand).toBe('/retro --milestone M001 --post');
      const milestone = { config: { deliver: { retro: 'milestone' } } };
      for (const options of [milestone, always]) {
        const report = await retroOf('M001', options);
        expect(report.retro?.command).toMatch(/--milestone M001 --post$/);
        expect(report.release?.retroCommand).toBeUndefined();
      }
    });

    it('keeps the retro comment of a milestone that has one, unless --retro forces it', async () => {
      const done = {
        gates: {
          releaseGate: (input: Parameters<typeof releaseGate>[0]) => {
            const gate = releaseGate(input);
            return { ...gate, evidence: { ...gate.evidence, retroDone: true } };
          },
        },
      } as Partial<TreeInput>;
      for (const options of [done, { ...done, ...always }]) {
        const report = await retroOf('M001', options);
        expect(report.release?.result).toBe('pass');
        expect(report.retro).toBeUndefined();
      }
      const forced = await retroOf('M001', { ...done, retro: true });
      expect(forced.retro?.command).toMatch(/--milestone M001 --post$/);
    });

    it('runs no milestone retro while no release gate ran', async () => {
      [12, 13, 14, 15].forEach(close);
      change(21, { labels: ['pbi', 'interactive'] });
      const report = await retroOf('M001');
      expect(report.release).toBeUndefined();
      expect(report.retro).toBeUndefined();
    });

    it('refuses another deliver.retro string', async () => {
      await expect(treeLead('4', { config: { deliver: { retro: 'x' } } }).step()).rejects.toThrow(
        /deliver.retro/,
      );
    });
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

    it('is not closed when the tracker refuses', async () => {
      scenario({ closeFails: true });
      [12, 13, 14, 15].forEach(close);
      const out = await drive(treeLead('4'));
      expect(out.report).toMatchObject({ outcome: 'done', features: [{ closed: false }] });
      expect(out.report.features[0]!.reason).toContain('not closed: HTTP 403');
      expect(closes()).toEqual([]);
    });
  });

  // 5: the implementer of #15 starts; 6: it runs; 7: its review starts
  it.each([5, 6, 7])(
    'a new run after %i actions of a lead: the leaf in flight goes on from the tracker, no leaf merges twice',
    async (max) => {
      const before = treeLead('4');
      const first = await drive(before, {}, { max });
      expect(names(first.actions).at(-1)).toMatch(/^#15 /);
      const after = treeLead('4');
      const out = await drive(after, {}, { prefix: 'new-' });
      expect(names(out.actions)[0]).toMatch(/^#15 /);
      for (const action of out.actions)
        if (action.do === 'wait-any')
          for (const handle of action.handles) expect(handle).toMatch(/^new-/);
      expect(out.report).toMatchObject({ outcome: 'done', waiting: [] });
      // #13 was delivered by the lead before: closed, it is no leaf of the new run
      expect(numbers(out.report)).toEqual([15, 14, 12]);
      expect(merges()).toEqual([13, 15, 14, 12]);
      profile.expectRun(after.written());
    },
  );

  it('starts a leaf an earlier run left in an agent:* stage from the tracker', async () => {
    change(33, { labels: ['pbi', 'agent:implementing'] });
    const first = await treeLead('6').step();
    expect(first).toMatchObject({ do: 'start-worker', name: '#33 implement' });
  });

  it('starts no other leaf after a refused start, and a new run starts it again (#1309)', async () => {
    change(14, { blockedBy: [] });
    const lead = treeLead('4');
    const first = (await lead.step()) as Start;
    const refused = { name: first.name, error: 'declined' };
    const end = (await lead.step(refused)) as { do: string; report: TreeReport };
    const reason = 'the implementer did not start: declined';
    expect(end).toMatchObject({ do: 'end', report: { outcome: 'held', reason } });
    expect(held(end.report)).toEqual([[13, reason]]);
    expect(await lead.step(refused)).toEqual(end);
    expect(await treeLead('4').step()).toMatchObject({ name: '#13 implement' });
  });

  it('closes a merged leaf before what it blocks starts (#1321)', async () => {
    const lead = treeLead('4');
    const out = await drive(lead, {}, { max: 5 });
    expect(out.actions.at(-1)).toMatchObject({ name: '#15 implement' });
    expect(closes()).toEqual([13]);
  });

  it('never starts a leaf merged by someone else and ends with it held, without a wait', async () => {
    mergedBefore(13);
    const out = await drive(treeLead('4'));
    expect(starts(out.actions)).toEqual([]);
    expect(out.actions.map((a) => a.do)).toEqual(['end']);
    expect(held(out.report)).toContainEqual([13, 'merged, the issue is still open']);
    expect(closes()).toEqual([]);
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
      expect(JSON.parse(out)).toMatchObject({ do: 'start-worker', name: '#13 implement' });
    }
    await expect(
      runGate(stepScript, ['tree', '12', '--run', uuid7()], { cwd: repo, env }),
    ).resolves.toMatchObject({ result: 'usage' });
    rmSync(config, { recursive: true });
  });
});
