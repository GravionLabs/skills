// deliver-lead: the Objective step drives the leaf flow of the ready leaves of every repository of an Objective, one
// leaf at a time (#1275). `objectiveStep` runs in-process over the fake tracker of the loop tests with `repositories`,
// read anew on every call; the scripted host of the leaf tests runs the implementers and reviewers in the repository
// of each start, and the real gates merge and close each leaf.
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
  GATES,
  SESSION_BUDGET_S,
  type Action,
  type StepResult,
} from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import {
  MEMBER_BUDGET_S,
  type ObjectiveAction,
  type ObjectiveInput,
  type ObjectiveReport,
  objectiveStep,
} from '../../../skills/delivery/deliver-lead/scripts/objective.mts';
import { UsageError } from '../../../skills/delivery/deliver/scripts/gates/result.mts';
import { stepCli } from '../../../skills/delivery/deliver-lead/scripts/step.mts';
import { releaseGate } from '../../../skills/delivery/deliver/scripts/gates/release-gate.mts';
import { treeStep } from '../../../skills/delivery/deliver-lead/scripts/tree.mts';
import { uuid7 } from '../../../skills/delivery/deliver/scripts/events.mts';
import { type ProfileEvent, profileValidator } from '../../helpers/agent-events-profile.ts';
import { type HostScenario, runLead } from './deliver-lead/fake-host.mts';
import { objective } from './deliver/objective-scenario.ts';
import { type FakeIssue, type Scenario, create } from './deliver/tracker/fake.mts';

const trackers = path.resolve(__dirname, 'deliver/tracker');
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);
const REF = 'x/app#1';
const ANSWER = '<!-- deliver-triage: answer -->';
const BY_SCRIPT = 'merged by the step script (gate merge-approved: pass)';
const CLOSED_HERE = 'closed by the tree flow: all its sub-issues are closed';

let dir: string;
let checkout: string;
let fakeDir: string;
let events: string;
const cwd = process.cwd();
const saved = { ...process.env };

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'deliver-lead-objective-'));
  const origin = path.join(dir, 'origin.git');
  checkout = path.join(dir, 'repo');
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
  execFileSync('git', ['clone', '-q', '--branch', 'release/next', origin, checkout]);
  Object.assign(process.env, {
    FAKE_DIR: fakeDir,
    DELIVER_TRACKER_DIR: trackers,
    DELIVER_TICK_MS: '1',
    AGENT_EVENTS_DIR: events,
  });
  // the guard and merge-approved CLIs and the step script judge the checkout of the working directory
  process.chdir(checkout);
});
afterAll(() => {
  process.chdir(cwd);
  process.env = saved;
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  for (const name of readdirSync(fakeDir)) rmSync(path.join(fakeDir, name), { force: true });
  rmSync(path.join(checkout, '.git/deliver'), { recursive: true, force: true });
});

/** The Objective `x/app#1` of the loop tests, with the files of a pull request per repository. */
function scenario(...args: Parameters<typeof objective>): void {
  const value = { ...objective(...args), perRepo: true };
  writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify(value));
}
/** What a person does to an issue of a repository. */
function change(repo: string, number: number, extra: Partial<FakeIssue>) {
  const file = path.join(fakeDir, 'scenario.json');
  const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
  Object.assign(
    value.repositories![repo]!.issues!.find((i) => i.number === number)!,
    extra,
  );
  writeFileSync(file, JSON.stringify(value));
}
/** A person releases the milestone `M001` of a repository: it is closed. */
function release(repo: string) {
  const file = path.join(fakeDir, 'scenario.json');
  const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
  value.repositories![repo]!.milestones = [{ title: 'M001', closed: true }];
  writeFileSync(file, JSON.stringify(value));
}

type Start = Extract<Action, { do: 'start-worker' }>;

/** An Objective lead of one run: its own clock and the step with fresh trackers per call, as step.mts makes them. */
function objectiveLead(options: Partial<ObjectiveInput> = {}) {
  const run = options.run ?? uuid7();
  const clock = { now: Date.parse('2026-11-28T12:00:00Z') };
  const tracker = (base: string, repo?: string, milestone?: string) =>
    create({
      cwd: checkout,
      base,
      selection: milestone ? { milestone } : {},
      trustAuthors: false,
      ...(repo && { repo }),
    });
  const step = (result?: StepResult) =>
    objectiveStep({
      tracker: tracker('release/next'),
      trackerOf: (repo, base, milestone) => tracker(base, repo, milestone),
      events,
      ref: REF,
      run,
      result,
      cwd: checkout,
      layers: [],
      now: () => clock.now,
      ...options,
    });
  const file = path.join(events, `${run}.jsonl`);
  const written = (): ProfileEvent[] =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  return { run, clock, step, written };
}

/**
 * Runs the lead until it ends; each action is asked twice and must not change nor write. `onAction` sees each action
 * after that, before the host executes it.
 */
async function drive(
  lead: ReturnType<typeof objectiveLead>,
  hosts: (issue: number, repo?: string) => HostScenario = () => ({}),
  onAction: (action: ObjectiveAction) => void = () => {},
) {
  const actions: ObjectiveAction[] = [];
  const out = await runLead(
    (result) => lead.step(result) as Promise<Action>,
    {
      fakeDir,
      scenario: hosts,
      max: 60,
      onWait: (timeout) => {
        lead.clock.now += timeout * 1000;
      },
    },
    async (action, again) => {
      actions.push(action as ObjectiveAction);
      const count = lead.written().length;
      expect(await again()).toEqual(action);
      expect(lead.written()).toHaveLength(count);
      onAction(action as ObjectiveAction);
    },
  );
  return { actions, report: out.report as unknown as ObjectiveReport };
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
const starts = (actions: ObjectiveAction[]) =>
  actions.filter((a) => a.do === 'start-worker') as Start[];
/** `<repo> <worker name>` of every start. */
const started = (actions: ObjectiveAction[]) => starts(actions).map((a) => `${a.repo} ${a.name}`);
const closes = () => lines('closes.jsonl').map((line) => `${line.repo}#${line.id}`);
const repoOf = (report: ObjectiveReport, repo: string) =>
  report.repositories.find((r) => r.repo === repo)!;
const delivered = (report: ObjectiveReport) =>
  report.repositories.flatMap((r) => r.delivered.map((l) => `${l.repo}#${l.number}`));
const waiting = (report: ObjectiveReport) =>
  report.repositories.flatMap((r) => r.waiting.map((l) => [`${l.repo}#${l.number}`, l.reason]));
const flow = (repo: string, ...issues: number[]) =>
  issues.flatMap((nr) => [`${repo} #${nr} implement`, `${repo} #${nr} review 1`]);

describe('objectiveStep', () => {
  it('delivers every ready leaf of two repositories, each worker in its repository, and closes their Features', async () => {
    scenario({ 'x/app': [{ work: [11, 12] }], 'x/lib': [{ work: [21] }] });
    const lead = objectiveLead({ config: { deliver: { maxSessions: 1 } } });
    const out = await drive(lead);
    // start order of the plan: by name without `Requires:`; x/cli has no Feature
    expect(started(out.actions)).toEqual([...flow('x/app', 11, 12), ...flow('x/lib', 21)]);
    expect(starts(out.actions)[0]!.brief).toContain('`/deliver 11 --base release/next`');
    expect(out.report).toMatchObject({
      ref: REF,
      outcome: 'done',
      reason: `no open PBI or Bug of ${REF}`,
      partlyReleased: false,
    });
    expect(out.report.repositories.map((r) => r.repo)).toEqual(['x/app', 'x/cli', 'x/lib']);
    expect(repoOf(out.report, 'x/app').delivered).toEqual(
      [11, 12].map((nr) => ({
        repo: 'x/app',
        number: nr,
        title: `[PBI] feat: work ${nr}`,
        pr: `https://example.test/pull/${100 + nr}`,
        reason: BY_SCRIPT,
      })),
    );
    expect(delivered(out.report)).toEqual(['x/app#11', 'x/app#12', 'x/lib#21']);
    expect(waiting(out.report)).toEqual([]);
    // the Features of both repositories, closed in their repositories (x/app#101, x/lib#102)
    expect(repoOf(out.report, 'x/app').features).toEqual([
      { number: 101, title: '[Feature] f', closed: true, reason: CLOSED_HERE },
    ]);
    expect(repoOf(out.report, 'x/lib').features).toMatchObject([{ number: 102, closed: true }]);
    expect(closes()).toEqual(['x/app#11', 'x/app#12', 'x/lib#21', 'x/app#101', 'x/lib#102']);
    // the merges went to the pull requests of their repositories
    expect(lines('x.app.merges.jsonl').map((m) => m.pull)).toEqual([111, 112]);
    expect(lines('x.lib.merges.jsonl').map((m) => m.pull)).toEqual([121]);
    expect(out.report).not.toHaveProperty('open');

    // one run of the Objective, valid against deliver@2
    const written = lead.written();
    profile.expectRun(written);
    for (const event of written) expect(event.deliver).toMatchObject({ objective: REF });
    expect(written[0]).toMatchObject({
      type: 'run.started',
      subject: { kind: 'fake.issue', id: REF, title: '[Objective] o' },
    });
    expect(written.filter((e) => e.type.startsWith('run.')).map((e) => e.type)).toEqual([
      'run.started',
      'run.finished',
    ]);
    // the events of a repository carry it, and their task ids are qualified by it
    const ofRepo = written.filter((e) => typeof e.task === 'string' && e.task !== 'objective');
    expect(new Set(ofRepo.map((e) => e.task))).toEqual(
      new Set(['x/app:issue-11', 'x/app:issue-12', 'x/lib:issue-21']),
    );
    for (const event of ofRepo)
      expect(String(event.task).startsWith(`${(event.deliver as { repo: string }).repo}:`)).toBe(
        true,
      );
    for (const event of written.filter((e) => e.type.startsWith('deliver.')))
      expect(event.deliver).toHaveProperty('repo', expect.stringMatching(/^x\//));
    // report.md names each leaf by its repository
    const text = readFileSync(out.report.runReport!, 'utf8');
    for (const leaf of ['x/app#11', 'x/app#12', 'x/lib#21']) expect(text).toContain(`## ${leaf}`);
    // a repeated call gives the same end and closes nothing twice
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    expect(closes()).toHaveLength(5);
  });

  it('gives two leaves with the same number in two repositories their own workers and results', async () => {
    scenario({ 'x/app': [{ work: [5] }], 'x/lib': [{ work: [5] }] });
    const guards: string[][] = [];
    const lead = objectiveLead({
      leafGates: {
        guard: (args) => {
          guards.push(args);
          return GATES.guard(args);
        },
      },
    });
    const out = await drive(lead);
    // both leaves are in flight at once (maxSessions 3, one leaf per repository)
    expect(started(out.actions).sort()).toEqual([...flow('x/app', 5), ...flow('x/lib', 5)].sort());
    expect(
      new Set(
        starts(out.actions)
          .map((a) => a.env.DELIVER_REVIEW_FILE)
          .filter(Boolean),
      ).size,
    ).toBe(2);
    expect(delivered(out.report)).toEqual(['x/app#5', 'x/lib#5']);
    expect(lines('x.app.merges.jsonl')).toHaveLength(1);
    expect(lines('x.lib.merges.jsonl')).toHaveLength(1);
    // every guard call names the repository of its leaf
    expect(guards.map((args) => args.slice(-2))).toEqual(
      expect.arrayContaining([
        ['--repo', 'x/app'],
        ['--repo', 'x/lib'],
      ]),
    );
    for (const args of guards) expect(args.at(-2)).toBe('--repo');
    const finished = lead
      .written()
      .filter((e) => e.type === 'task.finished' && e.task !== 'objective');
    expect(finished.map((e) => [e.task, e.outcome])).toEqual([
      ['x/app:issue-5', 'succeeded'],
      ['x/lib:issue-5', 'succeeded'],
    ]);
  });

  describe('the limits deliver.parallel and deliver.maxSessions (#1277)', () => {
    /** The most leaves in flight at once, in the run and per repository, from the leaf steps of the run file. */
    function peaks(written: ProfileEvent[]) {
      const flying = new Map<string, number>();
      const peak = { total: 0, repos: {} as Record<string, number> };
      for (const event of written) {
        const step = event.task === 'objective' ? (event.step as { name?: string }) : undefined;
        if (step?.name !== 'leaf') continue;
        const d = event.deliver as { repo: string; issue: number };
        if (event.type === 'step.started') flying.set(`${d.repo}#${d.issue}`, 1);
        else flying.delete(`${d.repo}#${d.issue}`);
        peak.total = Math.max(peak.total, flying.size);
        for (const repo of new Set([...flying.keys()].map((k) => k.split('#')[0]!)))
          peak.repos[repo] = Math.max(
            peak.repos[repo] ?? 0,
            [...flying.keys()].filter((k) => k.startsWith(`${repo}#`)).length,
          );
      }
      return peak;
    }
    const three = () =>
      scenario({
        'x/app': [{ work: [11, 12] }],
        'x/lib': [{ work: [21, 22] }],
        'x/cli': [{ work: [31, 32] }],
      });
    const config = (deliver: Record<string, unknown>) => ({ deliver });

    it('keeps at most deliver.parallel leaves of a repository and deliver.maxSessions leaves of the run in flight', async () => {
      three();
      const lead = objectiveLead({ config: config({ parallel: 2, maxSessions: 3 }) });
      const out = await drive(lead);
      expect(out.report.outcome).toBe('done');
      expect(delivered(out.report)).toHaveLength(6);
      const peak = peaks(lead.written());
      expect(peak.total).toBe(3);
      for (const repo of Object.keys(peak.repos)) expect(peak.repos[repo]).toBeLessThanOrEqual(2);
      expect(Math.max(...Object.values(peak.repos))).toBe(2);
      // one merge at a time per repository: the merge steps of a repository never overlap
      for (const repo of ['x/app', 'x/lib', 'x/cli']) {
        let merging: unknown;
        for (const event of lead.written().filter((e) => String(e.task).startsWith(`${repo}:`))) {
          const name = (event.step as { name?: string } | undefined)?.name;
          if (name === 'merge' && event.type === 'step.started') {
            expect(merging).toBeUndefined();
            merging = event.task;
          } else if (merging === event.task && (name === 'merge' || event.type === 'task.finished'))
            merging = undefined;
        }
      }
    });

    it('runs one leaf at a time with deliver.maxSessions 1, whatever deliver.parallel says', async () => {
      three();
      const lead = objectiveLead({ config: config({ parallel: 3, maxSessions: 1 }) });
      const out = await drive(lead);
      expect(delivered(out.report)).toHaveLength(6);
      expect(peaks(lead.written()).total).toBe(1);
    });

    it('holds the defaults 1 and 3 without config: one leaf per repository, three in the run', async () => {
      three();
      const lead = objectiveLead();
      const out = await drive(lead);
      expect(delivered(out.report)).toHaveLength(6);
      const peak = peaks(lead.written());
      expect(peak.total).toBe(3);
      expect(Math.max(...Object.values(peak.repos))).toBe(1);
    });

    it.each([
      ['deliver.parallel', { parallel: 0 }],
      ['deliver.parallel', { parallel: 1.5 }],
      ['deliver.parallel', { parallel: 'two' }],
      ['deliver.maxSessions', { maxSessions: 0 }],
      ['deliver.maxSessions', { maxSessions: -1 }],
      ['deliver.maxSessions', { maxSessions: '3x' }],
    ])('refuses %s %j before any start', async (key, value) => {
      three();
      const lead = objectiveLead({ config: config(value) });
      await expect(lead.step()).rejects.toThrow(
        new RegExp(`${key.replace('.', '\\.')} needs a whole number from 1`),
      );
      expect(lead.written()).toHaveLength(0);
    });
  });

  describe('the wait for an upstream release (#1276)', () => {
    const REQUIRES = 'Requires: x/lib@M001 rc';
    const attentions = (written: ProfileEvent[]) =>
      written
        .filter((e) => e.type === 'attention' || e.type === 'attention.resolved')
        .filter((e) => String(e.id).startsWith('waiting-'))
        .map((e) =>
          e.type === 'attention'
            ? [e.id, e.reason, e.text, e.needsYou, (e.deliver as { repo?: string }).repo]
            : [e.id, 'resolved'],
        );
    type Wait = Extract<ObjectiveAction, { do: 'wait-any' }>;
    const waits = (actions: ObjectiveAction[]) =>
      actions.filter((a): a is Wait => a.do === 'wait-any' && a.handles.length === 0);

    it('starts nothing of a repository until the milestone it requires is closed, then in the same run', async () => {
      scenario({ 'x/app': [{ work: [11], body: REQUIRES }], 'x/lib': [{ work: [21] }] });
      const lead = objectiveLead();
      let waited = 0;
      const out = await drive(lead, undefined, (action) => {
        // the second wait without handles: a person tags the release
        if (action.do === 'wait-any' && action.handles.length === 0 && ++waited === 2)
          release('x/lib');
      });
      expect(started(out.actions)).toEqual([...flow('x/lib', 21), ...flow('x/app', 11)]);
      // x/app#11 starts only after the waits
      const firstApp = out.actions.findIndex((a) => a.do === 'start-worker' && a.repo === 'x/app');
      const found = waits(out.actions);
      expect(found).toHaveLength(2);
      expect(out.actions.indexOf(found[1]!)).toBeLessThan(firstApp);
      // the reviewer of x/lib#21 is closed with the first wait
      const { timeout: first, ...rest } = found[0]!;
      expect(first).toBe(30);
      expect(rest).toEqual({
        do: 'wait-any',
        handles: [],
        why: `waiting for x/lib@M001: nothing else of ${REF} can start`,
        close: ['w2-reviewer'],
      });
      expect(found[1]).not.toHaveProperty('close');
      expect(out.report).toMatchObject({ outcome: 'done', reason: `no open PBI or Bug of ${REF}` });
      expect(delivered(out.report)).toEqual(['x/lib#21', 'x/app#11']);
      // once per repository and text: for you once nothing runs, resolved when the release exists
      const text = 'x/app: upstream x/lib@M001 not released';
      expect(attentions(lead.written())).toEqual([
        ['waiting-x/app', 'deliver.waiting-upstream', text, false, 'x/app'],
        ['waiting-x/app', 'resolved'],
        ['waiting-x/app', 'deliver.waiting-upstream', text, true, 'x/app'],
        ['waiting-x/app', 'resolved'],
      ]);
      profile.expectRun(lead.written());
    });

    it('ends held after deliver.handoverMinutes without a leaf in flight and names the release', async () => {
      scenario({ 'x/app': [{ work: [11], body: REQUIRES }] });
      const lead = objectiveLead({ config: { deliver: { handoverMinutes: 10 } } });
      const begin = lead.clock.now;
      const out = await drive(lead);
      const found = waits(out.actions);
      expect(found.length).toBeGreaterThan(1);
      expect(out.actions.slice(0, found.length)).toEqual(found);
      for (const wait of found) {
        expect(wait.timeout).toBeGreaterThanOrEqual(30);
        expect(wait.timeout).toBeLessThanOrEqual(300);
      }
      expect(lead.clock.now - begin).toBeGreaterThanOrEqual(10 * 60_000);
      const reason = 'waiting for x/lib@M001: yours to release';
      expect(out.report).toMatchObject({ outcome: 'held', reason });
      expect(waiting(out.report)).toEqual([['x/app#11', 'upstream x/lib@M001 not released']]);
      expect(started(out.actions)).toEqual([]);
      // the attention stays open for the owner and was written once
      expect(attentions(lead.written())).toEqual([
        [
          'waiting-x/app',
          'deliver.waiting-upstream',
          'x/app: upstream x/lib@M001 not released',
          true,
          'x/app',
        ],
      ]);
      // the next start of the run goes on from the tracker: the end stays the end
      expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    });

    it('ends at once with deliver.handoverMinutes 0', async () => {
      scenario({ 'x/app': [{ work: [11], body: REQUIRES }] });
      const out = await drive(objectiveLead({ config: { deliver: { handoverMinutes: 0 } } }));
      expect(out.actions.map((a) => a.do)).toEqual(['end']);
      expect(out.report).toMatchObject({
        outcome: 'held',
        reason: 'waiting for x/lib@M001: yours to release',
      });
    });

    it('refuses a deliver.handoverMinutes that is no whole number from 0', async () => {
      scenario({ 'x/app': [{ work: [11] }] });
      await expect(
        objectiveLead({ config: { deliver: { handoverMinutes: -1 } } }).step(),
      ).rejects.toThrow(/handoverMinutes/);
    });

    it('does not wait for a leaf that is held by another reason as well', async () => {
      scenario({ 'x/app': [{ work: [11], body: REQUIRES }] });
      change('x/app', 11, { labels: ['pbi', 'needs-decision'] });
      const lead = objectiveLead();
      const out = await drive(lead);
      // no wait for a release; the held leaf is judged by a triage worker, which leaves no result
      expect(out.actions.map((a) => a.do)).toEqual(['start-worker', 'wait-any', 'end']);
      expect(started(out.actions)).toEqual(['x/app #11 triage']);
      expect(out.report.reason).toBe(`nothing of ${REF} is ready: 1 held`);
      expect(attentions(lead.written())).toEqual([]);
    });

    it('drops an invalid Requires: line as the plan does: it blocks nothing', async () => {
      scenario({ 'x/app': [{ work: [11], body: 'Requires: x/lib@latest released' }] });
      const out = await drive(objectiveLead());
      expect(started(out.actions)).toEqual(flow('x/app', 11));
      expect(waits(out.actions)).toEqual([]);
      expect(out.report).toMatchObject({ outcome: 'done' });
    });
  });

  it('never starts a leaf the plan does not call ready, nor one handed over, and lists them with their reasons', async () => {
    scenario({ 'x/app': [{ work: [11, 12, 13] }] });
    change('x/app', 12, { labels: ['pbi', 'needs-decision'] });
    change('x/app', 13, { labels: ['pbi', 'agent:handover'] });
    const out = await drive(objectiveLead());
    // #12 is judged by a triage worker; #13 was handed over by a person and is no case
    expect(started(out.actions)).toEqual(['x/app #12 triage', ...flow('x/app', 11)]);
    expect(out.report).toMatchObject({ outcome: 'held', partlyReleased: false });
    expect(waiting(out.report)).toEqual([
      ['x/app#12', 'needs-decision'],
      ['x/app#13', 'handed over (agent:handover): a person decides'],
    ]);
    expect(repoOf(out.report, 'x/app').features).toMatchObject([
      { number: 101, closed: false, reason: 'open sub-issues: #12, #13' },
    ]);
  });

  it('starts nothing of a deferred Feature and reports the Objective partly released', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21], labels: ['deferred'] }] });
    const out = await drive(objectiveLead());
    expect(started(out.actions)).toEqual(flow('x/app', 11));
    expect(out.report).toMatchObject({ outcome: 'done', partlyReleased: true });
    expect(repoOf(out.report, 'x/lib')).toEqual({
      repo: 'x/lib',
      delivered: [],
      waiting: [],
      features: [
        { number: 102, title: '[Feature] f', closed: false, reason: 'deferred', deferred: true },
      ],
      units: [],
    });
    expect(closes()).toEqual(['x/app#11', 'x/app#101']);
  });

  it('ends before any start when the plan has gaps', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [] }] });
    const lead = objectiveLead();
    const out = await drive(lead);
    expect(out.actions.map((a) => a.do)).toEqual(['end']);
    expect(out.report).toMatchObject({ outcome: 'held', gaps: ['x/lib#102'] });
    expect(out.report.reason).toContain('x/lib#102');
    expect(waiting(out.report)).toEqual([['x/app#11', 'not started: the plan has gaps']]);
    expect(closes()).toEqual([]);
    expect(lead.written().filter((e) => (e.step as { name?: string })?.name === 'leaf')).toEqual(
      [],
    );
    profile.expectRun(lead.written());
  });

  it('starts no further leaf in any repository after a refused start', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    const lead = objectiveLead();
    const first = (await lead.step()) as Start;
    expect(first).toMatchObject({ do: 'start-worker', name: '#11 implement', repo: 'x/app' });
    const refusal = { name: first.name, error: 'declined' };
    const end = (await lead.step(refusal)) as { do: 'end'; report: ObjectiveReport };
    const reason = 'the implementer did not start: declined';
    expect(end).toMatchObject({ do: 'end', report: { outcome: 'held', reason } });
    expect(waiting(end.report)).toEqual([
      ['x/app#11', reason],
      ['x/lib#21', `not started: ${reason}`],
    ]);
    expect(await lead.step(refusal)).toEqual(end);
  });

  it('ends a call whose plan cannot be read with an error and takes no leaf', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    const lead = objectiveLead();
    const first = (await lead.step()) as Start;
    const file = path.join(fakeDir, 'scenario.json');
    const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
    value.repositories!['x/lib']!.unreadable = true;
    writeFileSync(file, JSON.stringify(value));
    const count = lead.written().length;
    await expect(lead.step({ handle: 'a', name: first.name })).rejects.toThrow(/HTTP 404/);
    expect(lead.written()).toHaveLength(count);
  });

  it('refuses a reference that is no Objective, and the run of another Objective', async () => {
    scenario({ 'x/app': [{ work: [11] }] });
    await expect(objectiveLead({ ref: 'x/app#101' }).step()).rejects.toThrow(/no Objective/);
    await expect(objectiveLead({ ref: 'x/app' }).step()).rejects.toThrow(/no Objective/);
    const lead = objectiveLead();
    await lead.step();
    await expect(objectiveLead({ run: lead.run, ref: 'x/lib#1' }).step()).rejects.toThrow(
      /leads x\/app#1, not x\/lib#1/,
    );
  });

  it('leaves the tree flow to one repository: its usage error names step.mts objective', async () => {
    scenario({ 'x/app': [{ work: [11] }] });
    await expect(
      treeStep({
        tracker: create({
          cwd: checkout,
          base: 'release/next',
          selection: {},
          trustAuthors: false,
          repo: 'x/app',
        }),
        events,
        ref: '1',
        run: uuid7(),
        cwd: checkout,
      }),
    ).rejects.toThrow('#1 is an Objective: run step.mts objective x/app#1');
  });
});

describe('the release of a delivered unit (#1278)', () => {
  const gateEvents = (written: ProfileEvent[]) =>
    written.filter((e) => (e.step as { name?: string } | undefined)?.name === 'release-gate');
  const repoOfEvent = (e: ProfileEvent) => (e.deliver as { repo: string }).repo;
  const releaseAttentions = (written: ProfileEvent[]) =>
    written.filter((e) => e.type === 'attention' && e.reason === 'deliver.release');
  const counted = () => {
    const calls: string[] = [];
    const gate: typeof releaseGate = (input) => {
      calls.push(`${input.tracker.repo} ${input.milestone}`);
      return releaseGate(input);
    };
    return { calls, gate };
  };
  const READY = 'M001 is ready for its release pull request';

  it('checks each delivered milestone once, hands it to the owner once, and lists it per repository', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    const { calls, gate } = counted();
    const lead = objectiveLead({ releaseGate: gate });
    const out = await drive(lead);
    expect(calls.sort()).toEqual(['x/app M001', 'x/lib M001']);
    const written = lead.written();
    // the result is an event before the attention, per repository and unit
    for (const repo of ['x/app', 'x/lib']) {
      const own = gateEvents(written).filter((e) => repoOfEvent(e) === repo);
      expect(own.map((e) => e.type)).toEqual(['step.started', 'step.finished']);
      expect(own[1]!.deliver).toMatchObject({
        repo,
        unit: 'M001',
        release: { result: 'pass', reason: READY },
      });
      const attentions = releaseAttentions(written).filter((e) => repoOfEvent(e) === repo);
      expect(attentions).toHaveLength(1);
      expect(attentions[0]).toMatchObject({
        id: `release-${repo}@1`,
        needsYou: true,
        tone: 'warning',
      });
      expect(String(attentions[0]!.text)).toContain(`${repo} M001`);
      expect(own[1]!.seq).toBeLessThan(attentions[0]!.seq as number);
    }
    // the gate read the milestone as its selection
    expect(
      lines('units.jsonl')
        .filter((u) => (u.selection as { milestone?: string }).milestone)
        .map((u) => [u.repo, (u.selection as { milestone: string }).milestone])
        .sort(),
    ).toEqual([
      ['x/app', 'M001'],
      ['x/lib', 'M001'],
    ]);
    // no retro comment yet: the command is named, not run
    const gateOf = {
      result: 'pass',
      reason: READY,
      retroCommand: '/retro --milestone M001 --post',
    };
    expect(repoOf(out.report, 'x/app').units).toEqual([{ unit: 'M001', gate: gateOf }]);
    expect(repoOf(out.report, 'x/lib').units).toEqual([{ unit: 'M001', gate: gateOf }]);
    expect(repoOf(out.report, 'x/cli').units).toEqual([]);
    // a repeated call takes the recorded end and writes nothing
    const count = written.length;
    expect(await lead.step()).toEqual({ do: 'end', report: out.report });
    expect(lead.written()).toHaveLength(count);
    expect(calls).toHaveLength(2);
    // no release pull request: only the pull requests of the leaves were merged
    expect(lines('calls.jsonl').filter((c) => c.call === 'releasePull')).toEqual([]);
    expect(lines('x.app.merges.jsonl')).toHaveLength(1);
    profile.expectRun(written);
  });

  it('checks a unit as soon as it is delivered, while leaves of another repository are in flight', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21, 22, 23] }] });
    const { calls, gate } = counted();
    const lead = objectiveLead({ releaseGate: gate });
    const out = await drive(lead);
    expect(calls.sort()).toEqual(['x/app M001', 'x/lib M001']);
    const written = lead.written();
    const appGate = gateEvents(written).find((e) => repoOfEvent(e) === 'x/app')!;
    const libLeaves = written.filter(
      (e) =>
        e.type === 'step.finished' &&
        (e.step as { name?: string }).name === 'leaf' &&
        repoOfEvent(e) === 'x/lib',
    );
    expect(libLeaves).toHaveLength(3);
    expect(appGate.seq).toBeLessThan(libLeaves.at(-1)!.seq as number);
    expect(out.report.outcome).toBe('done');
  });

  it('lists a Feature without a milestone as delivered, with no gate', async () => {
    scenario({ 'x/app': [{ work: [11], milestone: '' }] });
    const { calls, gate } = counted();
    const lead = objectiveLead({ releaseGate: gate });
    const out = await drive(lead);
    expect(calls).toEqual([]);
    expect(gateEvents(lead.written())).toEqual([]);
    expect(releaseAttentions(lead.written())).toEqual([]);
    expect(repoOf(out.report, 'x/app').units).toEqual([{ unit: '#101' }]);
  });

  it('runs no gate for a milestone with an open leaf, nor for a released one', async () => {
    scenario({ 'x/app': [{ work: [11, 12] }], 'x/lib': [{ work: [21] }] });
    change('x/app', 12, { labels: ['pbi', 'needs-decision'] });
    release('x/lib');
    const { calls, gate } = counted();
    const out = await drive(objectiveLead({ releaseGate: gate }));
    expect(calls).toEqual([]);
    expect(repoOf(out.report, 'x/app').units).toEqual([]);
    expect(repoOf(out.report, 'x/lib').units).toEqual([]);
  });

  it('names a failed read in the unit and goes on with the other repositories', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    const lead = objectiveLead({
      releaseGate: (input) => {
        if (input.tracker.repo === 'x/app') throw new Error('HTTP 502\nbad gateway');
        return releaseGate(input);
      },
    });
    const out = await drive(lead);
    expect(out.report.outcome).toBe('done');
    expect(repoOf(out.report, 'x/app').units).toEqual([
      {
        unit: 'M001',
        gate: { result: 'fail', reason: 'release-gate not read: HTTP 502 bad gateway' },
      },
    ]);
    expect(repoOf(out.report, 'x/lib').units).toMatchObject([{ gate: { result: 'pass' } }]);
    expect(releaseAttentions(lead.written())).toHaveLength(2);
  });
});

describe('the triage of a held leaf (#1279)', () => {
  /** A label that a triage removes is gone from the issue at the next read of the plan. */
  const follow = () => {
    const file = path.join(fakeDir, 'scenario.json');
    const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
    value.labelsFollowRemovals = true;
    writeFileSync(file, JSON.stringify(value));
  };
  const decided = (...issues: number[]) => scenario({ 'x/app': [{ work: [11, ...issues] }] });
  const hold = (...issues: number[]) =>
    issues.forEach((nr) => change('x/app', nr, { labels: ['pbi', 'needs-decision'] }));
  /** The triage worker of each issue named in `by`; every other worker does what it does. */
  const triage = (by: Record<number, HostScenario['triage']>) => (issue: number) =>
    by[issue] ? { triage: by[issue] } : {};
  const triageStarts = (actions: ObjectiveAction[]) =>
    starts(actions).filter((a) => (a.role as string) === 'triage');
  const doneOf = (written: ProfileEvent[]) =>
    written
      .filter((e) => e.type === 'deliver.triage.done')
      .map((e) => e.deliver as Record<string, unknown>);

  it('starts one worker for a held needs-decision leaf, in its repository, and writes started before the action', async () => {
    decided(12);
    hold(12);
    const lead = objectiveLead();
    const seen: string[] = [];
    const out = await drive(
      lead,
      triage({
        12: { result: { action: 'needs-owner', reason: 'which one?', options: ['a', 'b'] } },
      }),
      (action) => {
        if (action.do === 'start-worker' && (action.role as string) === 'triage')
          seen.push(
            ...lead
              .written()
              .filter((e) => e.type === 'deliver.triage.started')
              .map((e) => JSON.stringify(e.deliver)),
          );
      },
    );
    const [worker] = triageStarts(out.actions);
    expect(worker).toMatchObject({
      role: 'triage',
      name: '#12 triage',
      repo: 'x/app',
      base: 'release/next',
    });
    expect(worker!.env.DELIVER_TRIAGE_FILE).toMatch(
      /x\/app\/triage-needs-decision-12\.result\.json$/,
    );
    expect(worker!.brief).toContain('`/deliver-triage --case ');
    expect(worker!.brief).toContain('deliver-triage/SKILL.md');
    expect(new Set(seen)).toEqual(
      new Set([
        JSON.stringify({ repo: 'x/app', case: 'needs-decision', issue: 12, objective: REF }),
      ]),
    );
    expect(triageStarts(out.actions)).toHaveLength(1);
    profile.expectRun(lead.written());
    expect(doneOf(lead.written())).toMatchObject([
      { action: 'needs-owner', case: 'needs-decision', issue: 12 },
    ]);
  });

  it('answers: comments once, removes the label, and delivers the leaf in the same run', async () => {
    decided(12);
    hold(12);
    follow();
    const lead = objectiveLead();
    const out = await drive(
      lead,
      triage({
        12: { result: { action: 'answer', answer: 'Yes, it does.', evidence: ['a.ts:1'] } },
      }),
    );
    expect(started(out.actions)).toEqual(['x/app #12 triage', ...flow('x/app', 11, 12)]);
    expect(delivered(out.report)).toEqual(['x/app#11', 'x/app#12']);
    expect(waiting(out.report)).toEqual([]);
    expect(lines('comments.jsonl').filter((c) => c.marker === ANSWER)).toMatchObject([
      {
        id: 12,
        marker: '<!-- deliver-triage: answer -->',
        body: expect.stringContaining('Yes, it does.'),
      },
    ]);
    expect(lines('calls.jsonl').filter((c) => c.call === 'removeLabel')).toEqual([
      { call: 'removeLabel', id: 12, label: 'needs-decision', repo: 'x/app' },
    ]);
    expect(out.report.triaged).toEqual(['x/app#12 answered: needs-decision removed']);
    expect(out.report).not.toHaveProperty('needsYou');
    expect(out.report).not.toHaveProperty('open');
    profile.expectRun(lead.written());
  });

  it('drops the leaf from the report and lists it as dropped by the triage', async () => {
    decided(12);
    hold(12);
    const out = await drive(
      objectiveLead(),
      triage({ 12: { result: { action: 'drop', reason: 'duplicate of #11' } } }),
    );
    expect(waiting(out.report)).toEqual([]);
    expect(out.report.triaged).toEqual(['x/app#12 dropped from the run: duplicate of #11']);
    expect(lines('comments.jsonl').filter((c) => c.marker === ANSWER)).toEqual([]);
  });

  it('re-runs a CI job once per run and job; the second ask goes to the owner', async () => {
    decided(12, 13);
    hold(12, 13);
    const rerun = { result: { action: 'rerun-ci', job: 7, reason: 'flaky runner' } };
    const lead = objectiveLead();
    const out = await drive(lead, triage({ 12: rerun, 13: rerun }));
    expect(lines('calls.jsonl').filter((c) => c.call === 'rerunJob')).toEqual([
      { call: 'rerunJob', job: 7, repo: 'x/app' },
    ]);
    expect(out.report.triaged).toEqual(['x/app#12 CI job 7 re-run: flaky runner']);
    expect(out.report.needsYou).toEqual([
      expect.stringMatching(
        /^x\/app#13 decide: rerun-ci refused: job 7 was re-run in this run already; the triage proposed: rerun-ci of job 7: flaky runner \(.*triage-needs-decision-13\.md\)$/,
      ),
    ]);
    profile.expectRun(lead.written());
  });

  it('writes a drafted follow-up and a prepared decision to the run folder and lists them under needsYou', async () => {
    decided(12, 13);
    hold(12, 13);
    const out = await drive(
      objectiveLead(),
      triage({
        12: { result: { action: 'draft-issue', title: '[PBI] feat: more', body: 'Do more.' } },
        13: { result: { action: 'needs-owner', reason: 'A or B?', options: ['A', 'B'] } },
      }),
    );
    const [draft, decide] = out.report.needsYou!;
    expect(draft).toMatch(
      /^x\/app#12 follow-up drafted: \[PBI\] feat: more \(.*triage-needs-decision-12\.md\)$/,
    );
    expect(decide).toMatch(/^x\/app#13 decide: A or B\? \(.*triage-needs-decision-13\.md\)$/);
    expect(readFileSync(/\((.*)\)$/.exec(draft!)![1]!, 'utf8')).toContain('Do more.');
    expect(readFileSync(/\((.*)\)$/.exec(decide!)![1]!, 'utf8')).toContain('1. A\n2. B');
    expect(out.report.triaged).toBeUndefined();
  });

  it('refuses an answer to a handed-over leaf and keeps the triage text for the owner', async () => {
    decided();
    const lead = objectiveLead();
    const out = await drive(lead, () => ({
      implementer: { blocked: true, question: 'which option?' },
      triage: { result: { action: 'answer', answer: 'Option b.', evidence: ['x'] } },
    }));
    expect(triageStarts(out.actions).map((a) => a.name)).toEqual(['#11 triage']);
    expect(lines('comments.jsonl').filter((c) => c.marker === ANSWER)).toEqual([]);
    expect(lines('calls.jsonl').filter((c) => c.call === 'removeLabel')).toEqual([]);
    expect(out.report.needsYou).toEqual([
      expect.stringMatching(
        /^x\/app#11 decide: answer refused: only a needs-decision of an issue is answered; the triage proposed: answer: Option b\./,
      ),
    ]);
    expect(waiting(out.report)[0]![0]).toBe('x/app#11');
    expect(doneOf(lead.written())).toMatchObject([
      { action: 'needs-owner', case: 'handover', issue: 11 },
    ]);
  });

  it('sends an unreadable result to the owner without quoting it', async () => {
    decided(12);
    hold(12);
    const out = await drive(objectiveLead(), triage({ 12: { result: 'SECRET {not json' } }));
    expect(out.report.needsYou).toHaveLength(1);
    expect(out.report.needsYou![0]).toContain('invalid triage result: not JSON');
    expect(JSON.stringify(out.report)).not.toContain('SECRET');
  });

  it.each([
    ['no result file', {}, /invalid triage result: no result file/],
    ['blocked', { blocked: true }, /triage failed: the worker ended without a result \(blocked\)/],
    [
      'error',
      { state: 'error' as const },
      /triage failed: the worker ended without a result \(error\)/,
    ],
    [
      'gone',
      { state: 'gone' as const },
      /triage failed: the worker ended without a result \(gone\)/,
    ],
    ['a session timeout', { state: 'timeout' as const }, /triage failed: session timeout/],
  ])('gives needs-owner and no second worker for a worker with %s', async (_name, script, why) => {
    decided(12);
    hold(12);
    const lead = objectiveLead({ sessionSeconds: 600 });
    const out = await drive(lead, triage({ 12: script }));
    expect(triageStarts(out.actions)).toHaveLength(1);
    expect(out.report.needsYou).toEqual([expect.stringMatching(why)]);
    expect(doneOf(lead.written())).toMatchObject([{ action: 'needs-owner' }]);
    expect(lines('calls.jsonl').filter((c) => c.call === 'removeLabel')).toEqual([]);
  });

  it('lists a worker that ended without a result as open in the report', async () => {
    decided(12);
    hold(12);
    const out = await drive(objectiveLead(), triage({ 12: { state: 'error' } }));
    expect(out.report.open).toMatchObject([{ repo: 'x/app', issue: 12, name: '#12 triage' }]);
  });

  it('judges a leaf whose leaf flow ended as owner-decides, in its repository', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    const out = await drive(objectiveLead(), (issue) =>
      issue === 21
        ? {
            implementer: { blocked: true },
            triage: { result: { action: 'needs-owner', reason: 'pick', options: ['a'] } },
          }
        : {},
    );
    expect(triageStarts(out.actions).map((a) => `${a.repo} ${a.name}`)).toEqual([
      'x/lib #21 triage',
    ]);
    expect(delivered(out.report)).toEqual(['x/app#11']);
    expect(out.report.needsYou).toEqual([expect.stringMatching(/^x\/lib#21 decide: pick /)]);
  });

  it('starts no worker for a leaf that ended as owner-merges, nor for a refused start', async () => {
    scenario({ 'x/app': [{ work: [11] }] });
    const merges = await drive(objectiveLead(), () => ({ implementer: { risk: 'high' } }));
    expect(merges.report.repositories[0]!.waiting.map((l) => l.class)).toEqual(['owner-merges']);
    expect(triageStarts(merges.actions)).toEqual([]);
    expect(merges.report.needsYou).toBeUndefined();

    scenario({ 'x/app': [{ work: [11] }] });
    const lead = objectiveLead();
    const first = (await lead.step()) as Start;
    const end = (await lead.step({ name: first.name, error: 'declined' })) as {
      report: ObjectiveReport;
    };
    expect(end.report.repositories[0]!.waiting[0]).toMatchObject({ class: 'refused' });
    expect(lead.written().filter((e) => e.type.startsWith('deliver.triage.'))).toEqual([]);
  });

  it('never triages a case twice in a run', async () => {
    decided(12);
    hold(12);
    const lead = objectiveLead();
    await drive(
      lead,
      triage({ 12: { result: { action: 'needs-owner', reason: 'r', options: ['a'] } } }),
    );
    expect(lead.written().filter((e) => e.type === 'deliver.triage.started')).toHaveLength(1);
    // the run is over: a call after its end returns the end and starts nothing
    expect((await lead.step()).do).toBe('end');
    expect(lead.written().filter((e) => e.type === 'deliver.triage.started')).toHaveLength(1);
  });

  it('puts a failed apply to the owner and applies nothing half', async () => {
    decided(12);
    hold(12);
    const lead = objectiveLead({
      trackerOf: (repo, base, milestone) => {
        const tracker = create({
          cwd: checkout,
          base,
          selection: milestone ? { milestone } : {},
          trustAuthors: false,
          repo,
        });
        return {
          ...tracker,
          commentOnce: () => {
            throw new Error('HTTP 403');
          },
        };
      },
    });
    const out = await drive(
      lead,
      triage({ 12: { result: { action: 'answer', answer: 'yes', evidence: ['a'] } } }),
    );
    expect(out.report.needsYou).toEqual([expect.stringMatching(/answer not applied: HTTP 403/)]);
    expect(lines('calls.jsonl').filter((c) => c.call === 'removeLabel')).toEqual([]);
  });
});

describe('a repository delivered by a loop member (#1280)', () => {
  const LOOP = JSON.stringify({ deliver: { objectiveMember: 'loop' } });
  /** `.agents/config.json` of a repository at its base branch; `throw`: it cannot be read. */
  const configOf = (repo: string, config: string) => {
    const file = path.join(fakeDir, 'scenario.json');
    const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
    value.repositories![repo]!.config = config;
    writeFileSync(file, JSON.stringify(value));
  };
  /** The member of the Feature of x/lib does `script`; every other worker does what it does. */
  const member =
    (script: HostScenario['loop-member']) =>
    (_issue: number, repo?: string): HostScenario =>
      repo === 'x/lib' ? { 'loop-member': script } : {};
  const memberStarts = (actions: ObjectiveAction[]) =>
    starts(actions).filter((a) => a.role === 'loop-member');
  const kinds = (written: ProfileEvent[]) =>
    written
      .filter(
        (e) => e.type === 'step.finished' && (e.step as { name: string }).name === 'member-kind',
      )
      .map((e) => e.deliver as Record<string, unknown>);

  it('gives each ready Feature of a loop repository one member and no implementer or reviewer of the lead', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21, 22] }] });
    configOf('x/lib', LOOP);
    const lead = objectiveLead();
    const seen: string[] = [];
    const out = await drive(lead, member({ close: [21, 22], exitCode: 0 }), (action) => {
      if (action.do === 'start-worker' && action.role === 'loop-member')
        seen.push(
          ...lead
            .written()
            .filter(
              (e) => e.type === 'step.started' && (e.step as { name: string }).name === 'member',
            )
            .map((e) => JSON.stringify((e.deliver as { feature: number }).feature)),
        );
    });
    expect(started(out.actions).sort()).toEqual([...flow('x/app', 11), 'x/lib #102 loop'].sort());
    const [start] = memberStarts(out.actions);
    expect(start).toMatchObject({
      role: 'loop-member',
      name: '#102 loop',
      repo: 'x/lib',
      base: 'release/next',
      env: {},
    });
    expect(start!.brief).toMatch(/`node \S+\/deliver\/scripts\/deliver-loop\.mts --feature 102`/);
    expect(start!.brief).toContain('exit code: <n>');
    expect(start!.brief).toContain('Change nothing yourself');
    // the step of the member is in the run file before its start is returned
    expect(seen).toEqual(['102']);
    // its wait has a budget of its own, longer than a leaf worker's session
    const waits = out.actions.filter(
      (a): a is Extract<ObjectiveAction, { do: 'wait-any' }> =>
        a.do === 'wait-any' && a.handles.length === 1 && a.handles[0]!.endsWith('loop-member'),
    );
    expect(waits.length).toBeGreaterThan(0);
    expect(MEMBER_BUDGET_S).toBe(6 * 60 * 60);
    expect(MEMBER_BUDGET_S).toBeGreaterThan(SESSION_BUDGET_S);
    for (const wait of waits) {
      expect(wait.timeout).toBeGreaterThan(SESSION_BUDGET_S);
      expect(wait.timeout).toBeLessThanOrEqual(MEMBER_BUDGET_S);
    }
    // the leaves are read from the tracker after the member
    expect(delivered(out.report).sort()).toEqual(['x/app#11', 'x/lib#21', 'x/lib#22']);
    expect(waiting(out.report)).toEqual([]);
    expect(out.report.outcome).toBe('done');
    expect(repoOf(out.report, 'x/lib').features).toMatchObject([{ number: 102, closed: true }]);
    expect(lines('x.lib.merges.jsonl')).toEqual([]);
    // the kind of every repository is recorded once; the member is closed after its report
    const written = lead.written();
    profile.expectRun(written);
    expect(kinds(written)).toEqual([
      { repo: 'x/app', member: 'lead', objective: REF },
      { repo: 'x/cli', member: 'lead', objective: REF },
      { repo: 'x/lib', member: 'loop', objective: REF },
    ]);
    expect(
      written
        .filter((e) => e.type === 'deliver.worker' || e.type === 'deliver.closed')
        .filter((e) => (e.deliver as { role: string }).role === 'loop-member')
        .map((e) => e.type),
    ).toEqual(['deliver.worker', 'deliver.closed']);
    expect(out.report).not.toHaveProperty('open');
  });

  it('reports the open leaves of a member from the tracker, with their hold and the exit code', async () => {
    scenario({ 'x/lib': [{ work: [21, 22, 23] }] });
    configOf('x/lib', LOOP);
    const out = await drive(
      objectiveLead(),
      member({ close: [21], hold: { 22: 'agent:handover', 23: 'needs-decision' }, exitCode: 1 }),
    );
    expect(memberStarts(out.actions)).toHaveLength(1);
    expect(delivered(out.report)).toEqual(['x/lib#21']);
    expect(waiting(out.report)).toEqual([
      ['x/lib#22', 'open after the loop of #101 (exit code 1): agent:handover'],
      ['x/lib#23', 'open after the loop of #101 (exit code 1): needs-decision'],
    ]);
    expect(out.report.outcome).toBe('held');
  });

  it.each([
    ['blocked', { blocked: true }, /held: the member ended without an exit code \(blocked\)/],
    ['error', { state: 'error' as const }, /held: the member ended without an exit code \(error\)/],
    ['gone', { state: 'gone' as const }, /held: the member ended without an exit code \(gone\)/],
    ['timed out', { state: 'timeout' as const }, /held: no end within 21600 s/],
  ])(
    'holds the Feature of a member that is %s, with the reason, and starts it no second time',
    async (_, script, reason) => {
      scenario({ 'x/lib': [{ work: [21] }] });
      configOf('x/lib', LOOP);
      const lead = objectiveLead();
      const out = await drive(lead, member(script));
      expect(memberStarts(out.actions)).toHaveLength(1);
      expect(started(out.actions)).toEqual(['x/lib #101 loop']);
      expect(waiting(out.report)).toEqual([['x/lib#21', expect.stringMatching(reason)]]);
      expect(out.report.outcome).toBe('held');
      // a failed member stays open: its loop may still run
      expect(out.report.open).toMatchObject([{ repo: 'x/lib', name: '#101 loop', issue: 101 }]);
      profile.expectRun(lead.written());
    },
  );

  it('holds a Feature whose member the host refused to start', async () => {
    scenario({ 'x/lib': [{ work: [21] }] });
    configOf('x/lib', LOOP);
    const lead = objectiveLead();
    const first = (await lead.step()) as Start;
    expect(first).toMatchObject({ role: 'loop-member', name: '#101 loop' });
    const end = await lead.step({ name: first.name, error: 'no terminal' });
    expect(end.do).toBe('end');
    const report = (end as { report: ObjectiveReport }).report;
    expect(waiting(report)).toEqual([
      ['x/lib#21', 'the loop of #101 held: did not start (no terminal)'],
    ]);
  });

  it('counts a member as one leaf in flight: with deliver.maxSessions 1 it starts after the leaf of the lead', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    configOf('x/lib', LOOP);
    const out = await drive(
      objectiveLead({ config: { deliver: { maxSessions: 1 } } }),
      member({ close: [21], exitCode: 0 }),
    );
    expect(started(out.actions)).toEqual([...flow('x/app', 11), 'x/lib #102 loop']);
    expect(delivered(out.report)).toEqual(['x/app#11', 'x/lib#21']);
  });

  it.each([
    ['no key', JSON.stringify({ deliver: { tracker: 'fake' } })],
    ['the value lead', JSON.stringify({ deliver: { objectiveMember: 'lead' } })],
    ['no file', undefined],
  ])('delivers a repository with %s by the lead as before', async (_, config) => {
    scenario({ 'x/lib': [{ work: [21] }] });
    if (config !== undefined) configOf('x/lib', config);
    const lead = objectiveLead();
    const out = await drive(lead);
    expect(started(out.actions)).toEqual(flow('x/lib', 21));
    expect(delivered(out.report)).toEqual(['x/lib#21']);
    expect(kinds(lead.written())).toContainEqual({ repo: 'x/lib', member: 'lead', objective: REF });
  });

  it('ends with a usage error that names the repository for another value, before anything is written', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    configOf('x/lib', JSON.stringify({ deliver: { objectiveMember: 'both' } }));
    const lead = objectiveLead();
    await expect(lead.step()).rejects.toThrow(
      new UsageError('deliver.objectiveMember of x/lib is lead or loop, not "both"'),
    );
    await expect(lead.step()).rejects.toBeInstanceOf(UsageError);
    expect(lead.written()).toEqual([]);
  });

  it('holds a repository whose config cannot be read and goes on with the others', async () => {
    scenario({ 'x/app': [{ work: [11] }], 'x/lib': [{ work: [21] }] });
    configOf('x/lib', 'throw');
    const lead = objectiveLead();
    const out = await drive(lead);
    expect(started(out.actions)).toEqual(flow('x/app', 11));
    expect(delivered(out.report)).toEqual(['x/app#11']);
    expect(waiting(out.report)).toEqual([
      ['x/lib#21', 'not started: .agents/config.json of x/lib not read: HTTP 500'],
    ]);
    expect(kinds(lead.written())).toContainEqual({
      repo: 'x/lib',
      held: '.agents/config.json of x/lib not read: HTTP 500',
      objective: REF,
    });
  });

  it('keeps the kind of its first read for the whole run', async () => {
    scenario({ 'x/lib': [{ work: [21] }] });
    configOf('x/lib', LOOP);
    const lead = objectiveLead();
    expect(await lead.step()).toMatchObject({ role: 'loop-member', name: '#101 loop' });
    // the config changes during the run: neither the lead's flow nor a usage error follow
    configOf('x/lib', JSON.stringify({ deliver: { objectiveMember: 'both' } }));
    const out = await drive(lead, member({ close: [21], exitCode: 0 }));
    expect(started(out.actions)).toEqual(['x/lib #101 loop']);
    expect(delivered(out.report)).toEqual(['x/lib#21']);
    expect(kinds(lead.written())).toHaveLength(3);
  });

  it('stops with an error before the start when the deliver skill is missing', async () => {
    scenario({ 'x/lib': [{ work: [21] }] });
    configOf('x/lib', LOOP);
    const lead = objectiveLead({ deliverSkill: () => undefined });
    await expect(lead.step()).rejects.toThrow(/lacks the skill deliver/);
    expect(
      lead.written().filter((e) => (e.step as { name?: string } | undefined)?.name === 'member'),
    ).toEqual([]);
  });
});

describe('step.mts objective', () => {
  it('prints the first start with its repository and refuses a second start of the run, --retro and a bare number', async () => {
    scenario({ 'x/lib': [{ work: [21] }] });
    mkdirSync(path.join(checkout, '.agents'), { recursive: true });
    writeFileSync(
      path.join(checkout, '.agents/config.json'),
      JSON.stringify({ deliver: { tracker: 'fake' } }),
    );
    try {
      const run = uuid7();
      await expect(stepCli(['objective', REF, '--run', run])).resolves.toMatchObject({
        do: 'start-worker',
        name: '#21 implement',
        repo: 'x/lib',
      });
      await expect(stepCli(['objective', REF, '--run', run])).rejects.toThrow(/has events/);
      await expect(stepCli(['objective', REF, '--run', uuid7(), '--retro'])).rejects.toThrow(
        /--retro/,
      );
      await expect(stepCli(['objective', '1', '--run', uuid7()])).rejects.toThrow(/usage/);
    } finally {
      rmSync(path.join(checkout, '.agents'), { recursive: true, force: true });
    }
  });
});
