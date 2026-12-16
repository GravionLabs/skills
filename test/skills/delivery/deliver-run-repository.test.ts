// deliver: the loop of one repository is a module (run-repository.mts), the stop request a shared object
// (stop-signal.mts). The loop itself is tested through deliver-loop-old.mts in deliver.test.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type RunEvent, limits } from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import { profileValidator } from '../../helpers/agent-events-profile';
import { leafStep } from '../../../skills/delivery/deliver/scripts/leaf.mts';
import { markBody } from '../../../skills/delivery/deliver/scripts/review.mts';
import { uuid7 } from '../../../skills/delivery/deliver/scripts/events.mts';
import { runLead } from './deliver/fake-host.mts';
import {
  type Outcome,
  type Scenario,
  READY,
  fixture,
  lines,
  loop,
  repo,
  root,
} from './deliver/run-loop';
import { FAKE_LOGIN, create } from './deliver/tracker/fake.mts';

const scripts = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts');
const { StopSignal } = (await import(
  path.join(scripts, 'stop-signal.mts')
)) as typeof import('../../../skills/delivery/deliver/scripts/stop-signal.mts');

describe('StopSignal', () => {
  const watched: InstanceType<typeof StopSignal>[] = [];
  afterEach(() => {
    vi.useRealTimers();
    for (const signal of watched.splice(0)) {
      process.removeListener('SIGINT', signal.request);
      process.removeListener('SIGBREAK', signal.request);
      process.removeListener('SIGTERM', signal.request);
    }
  });

  it('ends every enlisted session of every repository that shares it', () => {
    const signal = new StopSignal();
    const ended: string[] = [];
    signal.enlist(() => ended.push('a'));
    const unlist = signal.enlist(() => ended.push('b'));
    signal.enlist(() => ended.push('c'));
    unlist();
    expect(signal.stopped).toBe(false);
    signal.request();
    expect(signal.stopped).toBe(true);
    expect(ended).toEqual(['a', 'c']);
  });

  it('listens to Ctrl-C once and sees the stop file of any run folder it watches', () => {
    vi.useFakeTimers();
    const signal = new StopSignal();
    watched.push(signal);
    const dir = mkdtempSync(path.join(tmpdir(), 'stop-signal-'));
    try {
      const before = process.listenerCount('SIGINT');
      signal.watch(path.join(dir, 'one', 'stop'));
      signal.watch(path.join(dir, 'stop'));
      expect(process.listenerCount('SIGINT')).toBe(before + 1);
      // a terminated run ends its sessions too, so their scratch directories go (#1298)
      expect(process.listeners('SIGTERM')).toContain(signal.request);
      let ended = false;
      signal.enlist(() => {
        ended = true;
      });
      vi.advanceTimersByTime(500);
      expect(signal.stopped).toBe(false);
      writeFileSync(path.join(dir, 'stop'), '');
      vi.advanceTimersByTime(500);
      expect(signal.stopped).toBe(true);
      expect(ended).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('runObjective', () => {
  it('starts no unit after a stop request during its checkout', async () => {
    const { runObjective } = (await import(
      path.join(scripts, 'objective-run.mts')
    )) as typeof import('../../../skills/delivery/deliver/scripts/objective-run.mts');
    const signal = new StopSignal();
    const issue = (number: number, title: string, labels: string[]) => ({
      repo: 'x/app',
      number,
      title,
      labels,
      body: number === 1 ? '## Affected repos\n- x/app' : '',
      url: '',
      state: 'open' as const,
      milestone: 'M001',
    });
    const runUnit = vi.fn<() => Promise<never>>();
    const result = await runObjective({
      ref: 'x/app#1',
      reader: {
        issue: () => issue(1, '[Objective] o', ['objective']),
        parent: () => undefined,
        subIssues: ({ number }) => (number === 1 ? [issue(2, '[Feature] f', ['feature'])] : []),
        milestones: () => [],
        hasTag: () => false,
        mergeCommits: () => [],
        latestReleaseTag: () => undefined,
        tagContains: () => false,
        openObjectives: () => [],
        blockers: () => [],
      },
      checkouts: {
        checkout: async (repo) => {
          signal.request();
          return { repo, root: '/nowhere' };
        },
      },
      runUnit,
      pollSeconds: 1,
      idlePolls: 0,
      sleep: async () => {},
      signal,
      say: () => {},
      log: () => {},
      events: { open: () => ({ run: 'r', dir: undefined, origin: {} }), emit: () => {} } as never,
      started: {},
      onCounts: () => {},
    });
    expect(runUnit).not.toHaveBeenCalled();
    expect(result.exitCode).toBe(130);
  });
});

describe('deliver-loop-old.mts', () => {
  const cli = readFileSync(path.join(scripts, 'deliver-loop-old.mts'), 'utf8');

  it('runs the repository once through runRepository and exits with its code', () => {
    expect(cli).toContain("from './run-repository.mts'");
    expect(cli.match(/await runRepository\(/g)).toHaveLength(1);
    expect(cli).toContain('process.exit(result.exitCode)');
  });

  it('keeps no mutable state at module level', () => {
    expect(cli).not.toMatch(/^(let|var) /m);
  });
});

// #1194, #1314: the loop drives the leaf flow (leaf-driver.mts over process-host.mts) for every item.
// Each scenario ends with the stage label, merge calls, limit counts and results the loop's earlier flow had.
fixture();
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);

/** One PBI that the loop's items and `tracker.issue` (the step script) both know. */
function pbi(id: number, more: Partial<Scenario> = {}, labels: string[] = []): Scenario {
  const title = `[PBI] feat: parity ${id}`;
  return {
    items: [{ id, title, labels }],
    repositories: {
      'fake/repo': { issues: [{ number: id, title, labels: ['pbi', ...labels], body: '' }] },
    },
    shared: true,
    risks: { [id]: 'low' },
    ...more,
  };
}

/** Runs the loop into release/next. */
const inStep = (scenario: Scenario, options: Parameters<typeof loop>[1] = {}) =>
  loop(scenario, { ...options, args: ['--base', 'release/next', ...(options.args ?? [])] });

/** What a scenario persists for issue `id`: the stage left, the merges, the hand-over comments, the limit counts. */
const persisted = (out: Outcome, id: number) => ({
  stage: out.stages.filter((s) => s.id === id).at(-1)?.stage ?? null,
  merges: out.merges.length,
  handovers: out.comments.filter((c) => c.marker.startsWith('<!-- deliver-handover')).length,
  fixRounds: limits({ events: out.events as RunEvent[], issue: id, kind: 'fix', repo: 'fake/repo' })
    .evidence.count,
  updates: limits({
    events: out.events as RunEvent[],
    issue: id,
    kind: 'update',
    repo: 'fake/repo',
  }).evidence.count,
});

/** The second tries of the implement step of an issue. */
const retries = (out: Outcome, id: number) =>
  limits({
    events: out.events as RunEvent[],
    issue: id,
    kind: 'retry',
    step: 'implement',
    repo: 'fake/repo',
  }).evidence.count;

const approvedMark = (id: number) => ({
  [String(100 + id)]: [
    {
      login: FAKE_LOGIN,
      body: markBody({ verdict: 'approve', findings: [], unmet: [] }, 'abc123', 'low'),
    },
  ],
});

/**
 * How each scenario of the table below ends: exit code, stage, merges, hand-over comments, fix rounds, review rounds,
 * outcome and reason of the issue. The earlier flow of the loop ended each one alike (#1194, #1314).
 */
const ENDS: Record<
  number,
  [number, string | null, number, number, number, number, string, string?]
> = {
  201: [0, null, 1, 0, 0, 1, 'merged'],
  202: [0, null, 1, 0, 1, 2, 'merged'],
  203: [0, null, 1, 0, 0, 1, 'merged'],
  204: [
    3,
    'handover',
    0,
    1,
    0,
    1,
    'aside',
    'no risk level in ## Risk of the pull request, merge it yourself',
  ],
  205: [
    2,
    'handover',
    0,
    1,
    4,
    5,
    'aside',
    'needs-decision: review still asks for changes after 4 fix rounds (src/a.ts: broken; unmet: it works)',
  ],
  206: [2, 'handover', 0, 1, 0, 0, 'aside', 'session ended without a pull request'],
  207: [0, null, 1, 0, 0, 1, 'merged'],
  213: [
    3,
    'handover',
    0,
    1,
    0,
    0,
    'aside',
    'changes protected paths (.github/workflows/ci.yml), merge it yourself',
  ],
  214: [
    3,
    'handover',
    0,
    1,
    0,
    0,
    'aside',
    'changes protected paths (.github/workflows/ci.yml), merge it yourself',
  ],
  215: [
    3,
    'handover',
    0,
    1,
    0,
    0,
    'aside',
    'more than one open pull request (https://example.test/pull/315, https://example.test/pull/365), merge it yourself',
  ],
  216: [2, 'handover', 0, 1, 0, 0, 'aside', 'needs-decision'],
  223: [0, null, 1, 0, 1, 2, 'merged'],
};

describe('deliver loop: the leaf flow (#1194)', () => {
  it('drives the step script and warns of nothing', async () => {
    const out = await loop(pbi(227), { args: ['--base', 'release/next'] });
    expect(out.status, out.stdout + out.stderr).toBe(0);
    expect(out.events.flatMap((e) => (e.type === 'deliver.worker' ? [e.type] : []))).toHaveLength(
      2,
    );
    expect(out.stdout).not.toContain('deprecated');
    expect(out.results[0]).toMatchObject({
      reviews: [{ round: 1, verdict: 'approve' }],
      sessions: [{ tier: 'standard' }, { role: 'review' }],
    });
  });

  it('ignores deliver.leafFlow with the warning of an unknown key (#1314)', async () => {
    const config = path.join(repo, '.agents', 'config.json');
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, JSON.stringify({ deliver: { leafFlow: 'legacy' } }));
    try {
      const out = await inStep(pbi(228));
      expect(out.status).toBe(0);
      expect(out.events.filter((e) => e.type === 'deliver.worker')).toHaveLength(2);
      expect(out.stdout.match(/deliver\.leafFlow ignored/g)).toHaveLength(1);
    } finally {
      rmSync(config, { force: true });
    }
  });

  it.each<[string, number, (id: number) => Scenario]>([
    ['the pass path', 201, (id) => pbi(id)],
    ['a fix round', 202, (id) => pbi(id, { verdicts: ['changes', 'approve'] })],
    [
      'a retry of the merge gate',
      203,
      (id) => pbi(id, { gates: [{ state: 'pending', reported: true }, READY] }),
    ],
    ['a hand-over for the risk level', 204, (id) => pbi(id, { risks: { [id]: 'none' } })],
    [
      'the limit of fix rounds',
      205,
      (id) => pbi(id, { verdicts: ['changes', 'changes', 'changes', 'changes', 'changes'] }),
    ],
    ['a session without a pull request', 206, (id) => pbi(id, { noPull: true })],
    [
      'a pull request that changes a protected path',
      213,
      (id) => pbi(id, { files: ['.github/workflows/ci.yml'] }),
    ],
    [
      'an earlier pull request that changes a protected path',
      214,
      (id) => pbi(id, { earlierPull: true, files: ['.github/workflows/ci.yml'] }),
    ],
    [
      'two open pull requests of an earlier run',
      215,
      (id) => pbi(id, { earlierPull: true, twoPulls: [id] }),
    ],
    ['a session that asks for a decision', 216, (id) => pbi(id, { needsDecision: true })],
    // #1224: one repair session, then a review of the new head; a conflict it leaves sets the issue aside
    [
      'a repaired conflict',
      223,
      (id) => {
        // the head the repair pushes: the reviewer of either mode checks it out
        execFileSync('git', ['-C', repo, 'tag', '-f', 'cafe01']);
        return pbi(id, { conflictHeads: ['abc123'], plan: [{}, { push: 'cafe01' }] });
      },
    ],
    [
      // the mark is no verdict (#1222): reviewed, the level from the pull request
      'a resume from agent:approved',
      207,
      (id) => pbi(id, { earlierPull: true, pullComments: approvedMark(id) }, ['agent:approved']),
    ],
  ])('%s ends as the earlier flow did', async (_, id, make) => {
    const step = await inStep(make(id));
    const [status, stage, merges, handovers, fixRounds, reviews, outcome, reason] = ENDS[id]!;
    expect(step.status).toBe(status);
    // a conflict repair is an update round, counted apart from the fix rounds (#1501): both sum to the column
    const { updates, ...now } = persisted(step, id);
    expect({ ...now, fixRounds: Number(now.fixRounds) + Number(updates) }).toEqual({
      stage,
      merges,
      handovers,
      fixRounds,
    });
    expect(step.reviews).toHaveLength(reviews);
    expect(step.results.map((r) => [r.issue, r.outcome, r.reason])).toEqual([
      [id, outcome, reason],
    ]);
    // a resume on an approve mark merges only after a review of its own
    if (id === 207) expect(step.reviews).toHaveLength(1);
    // the repaired head is reviewed and merged, never the one before the repair
    if (id === 223) {
      expect(step.reviews).toHaveLength(2);
      expect(step.merges).toEqual([expect.objectContaining({ pull: 323, head: 'cafe01' })]);
    }
    profile.expectRun(step.events as never);
  });

  it('spends the three updates, no fix round, on a conflict that stays', async () => {
    const step = await inStep(pbi(226, { conflictHeads: ['abc123'] }));
    expect(step.status).toBe(2);
    expect(step.merges).toEqual([]);
    expect(persisted(step, 226)).toMatchObject({ fixRounds: 0, updates: 3 });
    expect(step.results[0]!.reason).toBe('conflicts with release/next (no update left: 3 per run)');
    profile.expectRun(step.events as never);
  });

  it('gives a session at the limit one more, then hands over (#1228)', async () => {
    const step = await inStep(pbi(221, { hangs: true }), { env: { DELIVER_SESSION_MS: '250' } });
    expect(step.sessions).toHaveLength(2);
    expect(step.results.map((r) => r.reason)).toEqual(['session timeout']);
    expect(step.status).toBe(2);
    expect(persisted(step, 221)).toMatchObject({
      stage: 'handover',
      merges: 0,
      handovers: 1,
      fixRounds: 0,
    });
    profile.expectRun(step.events as never);
  });

  it('waits for a session as long as --session-minutes says', async () => {
    // a hanging session the host never ends: only the wait budget of the step script ends the run, after one minute
    // of the shortened clock (600 ms); with the default of 90 minutes the test would run into its timeout
    const env = { DELIVER_TICK_MS: '10', DELIVER_SESSION_MS: '600000' };
    const out = await inStep(pbi(222, { hangs: true }), {
      env,
      args: ['--session-minutes', '1'],
    });
    expect(out.sessions).toHaveLength(1);
    expect(out.results.map((r) => r.reason)).toEqual(['session timeout']);
  });

  it('records the minutes per phase and role of a merged issue, and prints their totals', async () => {
    const out = await inStep(pbi(230));
    const result = out.results.find((r) => r.issue === 230)!;
    expect(result.outcome).toBe('merged');
    const phases = result.phases!;
    expect(Object.keys(phases)).toEqual(['implement', 'fix', 'review', 'checks', 'other']);
    expect(Object.values(phases).reduce((a, b) => a + b, 0)).toBe(result.minutes);
    expect(result.sessions!.map((s) => s.role)).toEqual(['implement', 'review']);
    for (const s of result.sessions!) expect(Number.isInteger(s.minutes)).toBe(true);
    expect(out.stdout).toMatch(
      /^minutes per phase: implement \d+, fix \d+, review \d+, checks \d+, other \d+$/m,
    );
  });

  it('phaseMinutes adds up to the minutes of the issue', async () => {
    const { phaseMinutes, roleOfWorker } = await import(path.join(scripts, 'run-repository.mts'));
    expect(phaseMinutes(10, { implement: 4.4, review: 2.6, checks: 1 })).toEqual({
      implement: 4,
      fix: 0,
      review: 3,
      checks: 1,
      other: 2,
    });
    // rounding above the total comes off the largest phase
    const over: Record<string, number> = phaseMinutes(5, { implement: 3.6, fix: 0.6, review: 1.4 });
    expect(Object.values(over).reduce((a, b) => a + b, 0)).toBe(5);
    expect(over.other).toBe(0);
    expect(roleOfWorker('#7 fix 2', 'implementer')).toBe('fix');
    expect(roleOfWorker('#7 implement', 'implementer')).toBe('implement');
    expect(roleOfWorker('#7 review 1', 'reviewer')).toBe('review');
  });

  it('never checks out a protected path: no review session', async () => {
    expect((await inStep(pbi(217, { files: ['.github/workflows/ci.yml'] }))).reviews).toEqual([]);
    const earlier = await inStep(pbi(218, { earlierPull: true, twoPulls: [218] }));
    expect(earlier.sessions).toEqual([]);
  });

  it('ends the run with exit 5 at the fourth harness failure in a row', async () => {
    // the step flow spends them on two issues: one second try per step
    const silent = { exit: 1, noPull: true, silent: true };
    const issue = (id: number) => ({
      number: id,
      title: `[PBI] feat: parity ${id}`,
      labels: ['pbi'],
    });
    const make = (): Scenario => ({
      ...pbi(219, { plan: [silent, silent, silent, silent] }),
      items: [219, 220].map((id) => ({ id, title: `[PBI] feat: parity ${id}` })),
      repositories: { 'fake/repo': { issues: [issue(219), issue(220)] } },
    });
    // The step flow measures its session budget (90 min) on the clock of DELIVER_TICK_MS: a tiny tick makes a slow
    // session a `session timeout`. It keeps the default tick (5.4 s a session).
    const out = await inStep(make());
    expect(out.status).toBe(5);
    // four failed sessions, then nothing more starts (a fifth would succeed)
    expect(out.sessions).toHaveLength(4);
    expect([...out.stdout.matchAll(/in a row\): waits (\d+) min/g)].map((m) => m[1])).toEqual([
      '5',
      '15',
      '60',
    ]);
    expect(out.stdout).toContain('failed: the harness failed 4 times in a row');
  });

  it('gives a harness failure one second try, then merges (#1227)', async () => {
    const id = 223;
    const silent = { exit: 1, noPull: true, silent: true };
    // the default tick: the session budget of the step flow runs on it
    const step = await inStep(pbi(id, { plan: [silent, {}] }));
    expect(step.status).toBe(0);
    expect(step.sessions).toHaveLength(2);
    expect(step.merges.filter((m) => m.pull === 100 + id)).toHaveLength(1);
    expect(step.comments.filter((c) => c.marker.startsWith('<!-- deliver-handover'))).toEqual([]);
    expect([...step.stdout.matchAll(/in a row\): waits (\d+) min/g)].map((m) => m[1])).toEqual([
      '5',
    ]);
    expect(persisted(step, id)).toMatchObject({
      stage: null,
      merges: 1,
      handovers: 0,
      fixRounds: 0,
    });
    expect(retries(step, id)).toBe(1);
    profile.expectRun(step.events as never);
  });

  it('counts the second try of a session that opened its pull request and then failed (#1227)', async () => {
    const id = 225;
    // exit 1 without a result line, but the pull request is open: the work is delivered, no wait follows
    const step = await inStep(pbi(id, { plan: [{ exit: 1, silent: true }, {}] }));
    expect(step.stdout).not.toMatch(/harness failed/);
    // a plain `error`: the second try of the step
    expect(retries(step, id)).toBe(1);
    expect(step.status).toBe(0);
    profile.expectRun(step.events as never);
  });

  it('hands a lone issue over at its second harness failure in the step flow (#1227)', async () => {
    const id = 224;
    const silent = { exit: 1, noPull: true, silent: true };
    const step = await inStep(pbi(id, { plan: [silent, silent] }));
    expect(step.status).toBe(2);
    expect(step.sessions).toHaveLength(2);
    expect(step.merges).toEqual([]);
    expect(persisted(step, id).stage).toBe('handover');
    expect(step.results[0]!.reason).toBe(
      'session failed: the harness failed again: the implementer ended without a result',
    );
    profile.expectRun(step.events as never);
  });

  it.each([
    ['--model', 'opus'],
    ['--review-model', 'opus'],
  ])('refuses %s before any session (exit 64)', async (flag, value) => {
    const out = await inStep(pbi(222), { args: [flag, value] });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain(`${flag} is not read: set models`);
    expect(out.sessions).toEqual([]);
  });

  it('a leaf the step loop left in review is finished by the step script on a host, merged once', async () => {
    const id = 211;
    const out = await inStep(pbi(id, { hangsOn: [`review:${id}`] }), {
      whenStdout: (text, stop) => {
        // the hanging reviewer runs
        if (/result: pr[\s\S]*working/.test(text)) stop();
      },
    });
    expect(out.status).toBe(130);
    // a stop writes no label
    expect(persisted(out, id).stage).toBeNull();
    // a start of its own: it reads the tracker, never the loop's events (#1312)
    const report = await lead(out.dir, id, { events: path.dirname(out.eventsFile) });
    expect(report).toMatchObject({ outcome: 'merged' });
    expect(
      lines<{ call: string; pull: number }>(path.join(out.dir, 'calls.jsonl')).filter(
        (c) => c.call === 'merge' && c.pull === 100 + id,
      ),
    ).toHaveLength(1);
    profile.expectRun(lines(out.eventsFile) as never);
  });

  it('a leaf the step script on a host left in review is finished by the step loop, merged once', async () => {
    const id = 212;
    const dir = path.join(root, `lead-${id}`);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify(pbi(id)));
    // the lead ends after it started the reviewer: the pull request is open, no label is left
    const ended = await lead(dir, id, { events: path.join(dir, 'lead-events'), max: 4 });
    expect(ended).toBeUndefined();
    expect(lines<{ stage: unknown }>(path.join(dir, 'stages.jsonl')).at(-1)?.stage).toBeNull();
    const out = await inStep(pbi(id), { resume: dir });
    expect(out.status).toBe(0);
    expect(out.merges.filter((m) => m.pull === 100 + id)).toHaveLength(1);
    // the loop reviewed the open pull request and started no implementer
    expect(out.sessions).toEqual([]);
    expect(out.reviews).toHaveLength(1);
    profile.expectRun(out.events as never);
  });
});

/**
 * The step script on the fake host (fake-host.mts) for issue `id` over the case directory `dir`, a run of its own. Ends
 * with the report, or undefined after `max` actions.
 */
async function lead(
  dir: string,
  id: number,
  { events, max = 40 }: { events: string; max?: number },
) {
  const saved = { cwd: process.cwd(), env: { ...process.env } };
  Object.assign(process.env, {
    FAKE_DIR: dir,
    DELIVER_TRACKER_DIR: path.join(__dirname, 'deliver', 'tracker'),
  });
  // the guard and merge-approved CLIs judge the checkout of the working directory
  process.chdir(repo);
  try {
    const tracker = create({ cwd: repo, selection: {}, trustAuthors: false, base: 'release/next' });
    const run = uuid7();
    const out = await runLead(
      (result) => leafStep({ tracker, events, issue: id, run, result, cwd: repo, layers: [] }),
      { fakeDir: dir, max, prefix: 'lead-' },
    );
    return out.report;
  } catch (error) {
    if (String(error).includes('no end after')) return undefined;
    throw error;
  } finally {
    process.chdir(saved.cwd);
    process.env = saved.env;
  }
}

describe('repair phase (#1503)', () => {
  const RED = { state: 'red', detail: 'ci red' };
  const issues = [
    { id: 301, title: '[PBI] feat: set aside for red' },
    { id: 302, title: '[PBI] feat: new issue' },
  ];

  it('repairs a pull request set aside for red before it starts a new issue', async () => {
    const out = await loop({ items: issues, earlierPull: [301], gates: [RED, READY] });
    expect(out.stdout).toContain('repair: #301 (red)');
    expect(out.results.map((r) => r.issue)[0]).toBe(301);
    expect(out.results.map((r) => r.issue)).toContain(302);
  });

  it('--repair starts no new issue', async () => {
    const out = await loop(
      { items: issues, earlierPull: [301], gates: [RED, READY] },
      { args: ['--repair'] },
    );
    expect(out.stdout).toContain('repair: #301 (red)');
    expect(out.results.map((r) => r.issue)).toEqual([301]);
  });

  it('lists a pull request with commits of someone else and repairs nothing', async () => {
    const out = await loop(
      { items: issues, earlierPull: [301], gates: [RED], foreignCommits: [301] },
      { args: ['--repair'] },
    );
    expect(out.stdout).toContain('#301 red, not repaired');
    expect(out.sessions).toHaveLength(0);
    expect(out.results.filter((r) => r.issue)).toEqual([]);
  });

  it('lists a pull request handed over by rule, green or red, and repairs nothing', async () => {
    const out = await loop(
      { items: issues, earlierPull: [301], gates: [RED], handedOver: { 301: 'protected-paths' } },
      { args: ['--repair'] },
    );
    expect(out.stdout).toContain('#301 red, not repaired (handed over: protected-paths)');
    expect(out.sessions).toHaveLength(0);
  });
});
