// deliver: the loop of one repository is a module (run-repository.mts), the stop request a shared object
// (stop-signal.mts). The loop itself is tested through deliver-loop.mts in deliver.test.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LIMIT_KINDS,
  type RunEvent,
  limits,
} from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import { profileValidator } from '../../helpers/agent-events-profile';
import { leafStep } from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import { markBody } from '../../../skills/delivery/deliver/scripts/review.mts';
import { runLead } from './deliver-lead/fake-host.mts';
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

describe('deliver-loop.mts', () => {
  const cli = readFileSync(path.join(scripts, 'deliver-loop.mts'), 'utf8');

  it('runs the repository once through runRepository and exits with its code', () => {
    expect(cli).toContain("from './run-repository.mts'");
    expect(cli.match(/await runRepository\(/g)).toHaveLength(1);
    expect(cli).toContain('process.exit(result.exitCode)');
  });

  it('keeps no mutable state at module level', () => {
    expect(cli).not.toMatch(/^(let|var) /m);
  });
});

// #1194: with `deliver.leafFlow` `step` the loop drives the step script of deliver-lead (leaf-driver.mts over
// process-host.mts). Each scenario runs in both modes: they end with the same stage label, merge calls, hand-over
// comments and limit counts.
fixture();
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);
const MODES = ['legacy', 'step'] as const;
type Mode = (typeof MODES)[number];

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

/** Runs the loop with `deliver.leafFlow` of `mode` in the project config. */
async function inMode(mode: Mode, scenario: Scenario, options: Parameters<typeof loop>[1] = {}) {
  const config = path.join(repo, '.agents', 'config.json');
  mkdirSync(path.dirname(config), { recursive: true });
  if (mode === 'step') writeFileSync(config, JSON.stringify({ deliver: { leafFlow: 'step' } }));
  try {
    return await loop(scenario, {
      ...options,
      args: ['--base', 'release/next', ...(options.args ?? [])],
    });
  } finally {
    rmSync(config, { force: true });
  }
}

/**
 * The hand-over text of the step flow names deliver-lead and its resume command (#1249); the legacy loop keeps its
 * wording. Parity is of the content, so the step wording maps back to the legacy one.
 */
const legacyWording = (body: string) =>
  body
    .replace('The deliver-lead run hands', 'The deliver loop hands')
    .replace(/resume the run with `\/deliver-lead \d+ --run [^`]+`/, 'start the loop again');

/** What a scenario persists for issue `id`: the stage left, the merges, the hand-over comments, the limit counts. */
const persisted = (out: Outcome, id: number) => ({
  stage: out.stages.filter((s) => s.id === id).at(-1)?.stage ?? null,
  merges: out.merges,
  handovers: out.comments
    .filter((c) => c.marker.startsWith('<!-- deliver-handover'))
    .map((c) => ({ ...c, body: legacyWording(c.body) })),
  // a resume and a session after a harness failure are counted by the step script of deliver-lead only: the loop
  // resumes without a new lead and starts its fresh session after a harness failure uncounted
  counts: Object.fromEntries(
    LIMIT_KINDS.filter((kind) => kind !== 'resume' && kind !== 'harness').map((kind) => [
      kind,
      limits({ events: out.events as RunEvent[], issue: id, kind, repo: 'fake/repo' }).evidence
        .count,
    ]),
  ),
});

const approvedMark = (id: number) => ({
  [String(100 + id)]: [
    {
      login: FAKE_LOGIN,
      body: markBody({ verdict: 'approve', findings: [], unmet: [] }, 'abc123', 'low'),
    },
  ],
});

describe('deliver.leafFlow step (#1194)', () => {
  it.each<[string, number, (id: number) => Scenario]>([
    ['the pass path', 201, (id) => pbi(id)],
    ['a fix round', 202, (id) => pbi(id, { verdicts: ['changes', 'approve'] })],
    [
      'a retry of the merge gate',
      203,
      (id) => pbi(id, { gates: [{ state: 'pending', reported: true }, READY] }),
    ],
    ['a hand-over for the risk level', 204, (id) => pbi(id, { risks: { [id]: 'high' } })],
    [
      'the limit of fix rounds',
      205,
      (id) => pbi(id, { verdicts: ['changes', 'changes', 'changes'] }),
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
    ['an unrepaired conflict', 224, (id) => pbi(id, { conflictHeads: ['abc123'] })],
    [
      // the mark is no verdict and no risk source of its own (#1222): reviewed, the level from an earlier result
      'a resume from agent:approved',
      207,
      (id) => {
        const earlier = path.join(repo, '.git', 'deliver', `earlier-${id}`);
        mkdirSync(earlier, { recursive: true });
        writeFileSync(
          path.join(earlier, `${id}.result.json`),
          JSON.stringify({ risk: { level: 'low' } }),
        );
        return pbi(id, { earlierPull: true, pullComments: approvedMark(id) }, ['agent:approved']);
      },
    ],
  ])('%s ends alike in both modes', async (_, id, make) => {
    const legacy = await inMode('legacy', make(id));
    const step = await inMode('step', make(id));
    expect(step.status).toBe(legacy.status);
    expect(persisted(step, id)).toEqual(persisted(legacy, id));
    expect(step.reviews.length).toBe(legacy.reviews.length);
    // a resume on an approve mark merges only after a review of its own
    if (id === 207) expect(step.reviews).toHaveLength(1);
    // the repaired head is reviewed and merged, never the one before the repair
    if (id === 223) {
      expect(step.reviews).toHaveLength(2);
      expect(step.merges).toEqual([expect.objectContaining({ pull: 323, head: 'cafe01' })]);
    }
    if (id === 224) expect(step.merges).toEqual([]);
    expect(step.results.map((r) => [r.issue, r.outcome, r.reason])).toEqual(
      legacy.results.map((r) => [r.issue, r.outcome, r.reason]),
    );
    profile.expectRun(step.events as never);
  });

  it('gives a session at the limit one more, then hands over, alike in both modes (#1228)', async () => {
    const env = { DELIVER_SESSION_MS: '250' };
    const make = () => pbi(221, { hangs: true });
    const legacy = await inMode('legacy', make(), { env });
    const step = await inMode('step', make(), { env });
    for (const out of [legacy, step]) {
      expect(out.sessions).toHaveLength(2);
      expect(out.results.map((r) => r.reason)).toEqual(['session timeout']);
    }
    expect(step.status).toBe(legacy.status);
    expect(persisted(step, 221)).toEqual(persisted(legacy, 221));
    profile.expectRun(step.events as never);
  });

  it('waits for a session as long as --session-minutes says', async () => {
    // a hanging session the host never ends: only the wait budget of the step script ends the run, after one minute
    // of the shortened clock (600 ms); with the default of 90 minutes the test would run into its timeout
    const env = { DELIVER_TICK_MS: '10', DELIVER_SESSION_MS: '600000' };
    const out = await inMode('step', pbi(222, { hangs: true }), {
      env,
      args: ['--session-minutes', '1'],
    });
    expect(out.sessions).toHaveLength(1);
    expect(out.results.map((r) => r.reason)).toEqual(['session timeout']);
  });

  it('never checks out a protected path: no review session in either mode', async () => {
    const make = () => pbi(217, { files: ['.github/workflows/ci.yml'] });
    for (const mode of MODES) expect((await inMode(mode, make())).reviews).toEqual([]);
    const earlier = await inMode('step', pbi(218, { earlierPull: true, twoPulls: [218] }));
    expect(earlier.sessions).toEqual([]);
  });

  it('ends the run with exit 5 at the fourth harness failure in a row, as legacy does', async () => {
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
    for (const mode of MODES) {
      // The step flow measures its session budget (90 min) on the clock of DELIVER_TICK_MS: a tiny tick makes a
      // slow session a `session timeout`. It keeps the default tick (5.4 s a session); legacy times out in real time.
      const env: Record<string, string> = mode === 'legacy' ? { DELIVER_TICK_MS: '0.01' } : {};
      const out = await inMode(mode, make(), { env });
      expect(out.status).toBe(5);
      // four failed sessions, then nothing more starts (a fifth would succeed)
      expect(out.sessions).toHaveLength(4);
      expect([...out.stdout.matchAll(/in a row\): waits (\d+) min/g)].map((m) => m[1])).toEqual([
        '5',
        '15',
        '60',
      ]);
      expect(out.stdout).toContain('failed: the harness failed 4 times in a row');
    }
  });

  it('waits and retries two harness failures on one issue, then merges it, as legacy does (#1227)', async () => {
    const id = 223;
    const silent = { exit: 1, noPull: true, silent: true };
    const make = () => pbi(id, { plan: [silent, silent, {}] });
    // legacy waits in real time, so a tiny tick; the step flow keeps the default (its session budget runs on it)
    const legacy = await inMode('legacy', make(), { env: { DELIVER_TICK_MS: '0.01' } });
    const step = await inMode('step', make());
    for (const out of [legacy, step]) {
      expect(out.status).toBe(0);
      expect(out.sessions).toHaveLength(3);
      expect(out.merges.filter((m) => m.pull === 100 + id)).toHaveLength(1);
      expect(out.comments.filter((c) => c.marker.startsWith('<!-- deliver-handover'))).toEqual([]);
      expect([...out.stdout.matchAll(/in a row\): waits (\d+) min/g)].map((m) => m[1])).toEqual([
        '5',
        '15',
      ]);
    }
    expect(persisted(step, id)).toEqual(persisted(legacy, id));
    // the step flow counts each restart after a harness failure, the timeout limit stays unused
    const count = (kind: string) =>
      limits({ events: step.events as RunEvent[], issue: id, kind, repo: 'fake/repo' }).evidence
        .count;
    expect([count('harness'), count('timeout')]).toEqual([2, 0]);
    profile.expectRun(step.events as never);
  });

  it('never counts a session that opened its pull request and then failed as a harness failure (#1227)', async () => {
    const id = 225;
    // exit 1 without a result line, but the pull request is open: the work is delivered, no wait follows
    const make = () => pbi(id, { plan: [{ exit: 1, silent: true }, {}] });
    const legacy = await inMode('legacy', make(), { env: { DELIVER_TICK_MS: '0.01' } });
    const step = await inMode('step', make());
    for (const out of [legacy, step]) {
      expect(out.stdout).not.toMatch(/harness failed/);
    }
    const count = (kind: string) =>
      limits({ events: step.events as RunEvent[], issue: id, kind, repo: 'fake/repo' }).evidence
        .count;
    // the step flow takes it as a plain `error` (one restart under the timeout limit); legacy sets it aside
    expect([count('harness'), count('timeout')]).toEqual([0, 1]);
    expect([legacy.status, step.status]).toEqual([2, 0]);
    profile.expectRun(step.events as never);
  });

  it('ends a lone issue with exit 5 at the fourth harness failure in both modes (#1227)', async () => {
    const id = 224;
    const silent = { exit: 1, noPull: true, silent: true };
    const make = () => pbi(id, { plan: [silent, silent, silent, silent] });
    // legacy waits in real time, so a tiny tick; the step flow keeps the default (its session budget runs on it)
    const legacy = await inMode('legacy', make(), { env: { DELIVER_TICK_MS: '0.01' } });
    const step = await inMode('step', make());
    for (const out of [legacy, step]) {
      expect(out.status).toBe(5);
      // three restarts after the waits, then nothing more starts: the restarts of one issue stay bounded
      expect(out.sessions).toHaveLength(4);
      expect(out.merges).toEqual([]);
      expect(out.stdout).toContain('failed: the harness failed 4 times in a row');
    }
    const [was, now] = [persisted(legacy, id), persisted(step, id)];
    expect(now.counts).toEqual(was.counts);
    // legacy hands the issue over (`harness failed`); the step flow keeps its stage, the next run resumes it (#1194)
    expect([was.stage, was.handovers.length]).toEqual(['handover', 1]);
    expect([now.stage, now.handovers.length]).toEqual(['implementing', 0]);
    const count = (kind: string) =>
      limits({ events: step.events as RunEvent[], issue: id, kind, repo: 'fake/repo' }).evidence
        .count;
    expect([count('harness'), count('timeout')]).toEqual([3, 0]);
    profile.expectRun(step.events as never);
  });

  it.each([
    ['--merge-risk', 'high'],
    ['--model', 'opus'],
    ['--review-model', 'opus'],
  ])('refuses %s with deliver.leafFlow step before any session (exit 64)', async (flag, value) => {
    const out = await inMode('step', pbi(222), { args: [flag, value] });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain(`${flag} is not read with deliver.leafFlow step`);
    expect(out.sessions).toEqual([]);
  });

  it('a leaf the step loop left in review is finished by deliver-lead, merged once', async () => {
    const id = 211;
    const out = await inMode('step', pbi(id, { hangsOn: [`review:${id}`] }), {
      whenStdout: (text, stop) => {
        // the hanging reviewer runs
        if (/result: pr[\s\S]*working/.test(text)) stop();
      },
    });
    expect(out.status).toBe(130);
    expect(persisted(out, id).stage).toBe('review');
    // the tracker shows the label the loop wrote
    writeFileSync(
      path.join(out.dir, 'scenario.json'),
      JSON.stringify(pbi(id, {}, ['agent:review'])),
    );
    const run = path.basename(out.eventsFile, '.jsonl');
    const report = await lead(out.dir, id, { run, events: path.dirname(out.eventsFile) });
    expect(report).toMatchObject({ outcome: 'merged' });
    expect(
      lines<{ call: string; pull: number }>(path.join(out.dir, 'calls.jsonl')).filter(
        (c) => c.call === 'merge' && c.pull === 100 + id,
      ),
    ).toHaveLength(1);
    profile.expectRun(lines(out.eventsFile) as never);
  });

  it('a leaf deliver-lead left in review is finished by the step loop, merged once', async () => {
    const id = 212;
    const dir = path.join(root, `lead-${id}`);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify(pbi(id)));
    // the lead ends after it started the reviewer: the label says review, the pull request is open
    const ended = await lead(dir, id, { events: path.join(dir, 'lead-events'), max: 4 });
    expect(ended).toBeUndefined();
    expect(lines<{ stage: string }>(path.join(dir, 'stages.jsonl')).at(-1)?.stage).toBe('review');
    const out = await inMode('step', pbi(id, {}, ['agent:review']), { resume: dir });
    expect(out.status).toBe(0);
    expect(out.merges.filter((m) => m.pull === 100 + id)).toHaveLength(1);
    // the loop reviewed the open pull request and started no implementer
    expect(out.sessions).toEqual([]);
    expect(out.reviews).toHaveLength(1);
    profile.expectRun(out.events as never);
  });

  it('ends with usage (exit 64) before any session for an unknown deliver.leafFlow', async () => {
    const config = path.join(repo, '.agents', 'config.json');
    mkdirSync(path.dirname(config), { recursive: true });
    writeFileSync(config, JSON.stringify({ deliver: { leafFlow: 'tree' } }));
    try {
      const out = await loop(pbi(221));
      expect(out.status).toBe(64);
      expect(out.stderr).toContain('deliver.leafFlow is legacy or step, not "tree"');
      expect(out.sessions).toEqual([]);
      expect(out.events).toEqual([]);
    } finally {
      rmSync(config, { force: true });
    }
  });
});

/**
 * deliver-lead on the fake host (fake-host.mts) for issue `id` over the case directory `dir`: resumes `run` when
 * given, else starts a run of its own. Ends with the report, or undefined after `max` actions.
 */
async function lead(
  dir: string,
  id: number,
  { run, events, max = 40 }: { run?: string; events: string; max?: number },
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
    let first = run !== undefined;
    const out = await runLead(
      (result) => {
        const resume = first;
        first = false;
        return leafStep({
          tracker,
          events,
          issue: id,
          run: run ?? `lead-${id}`,
          result,
          resume,
          cwd: repo,
          layers: [],
        });
      },
      { fakeDir: dir, issue: id, max, prefix: 'lead-' },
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
