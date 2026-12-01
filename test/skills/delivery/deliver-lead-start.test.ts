// deliver-lead: a start reads the state from the tracker (#1312). A call of `leafStep` without a result in a run of
// its own goes on from GitHub alone, whatever `agent:*` label the issue has: a merged pull request ends as delivered,
// no open pull request starts the implementer, an open one goes to review at its head. No verdict, mark or event of
// an earlier run decides; a mark only raises the risk level (ADR 0013). `leafStep` runs in-process with a scripted
// host (fake-host.mts) over the fake tracker of the loop tests.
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
  GATES,
  type LeafGates,
  leafStep,
} from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import { uuid7 } from '../../../skills/delivery/deliver/scripts/events.mts';
import { markBody } from '../../../skills/delivery/deliver/scripts/review.mts';
import { type ProfileEvent, profileValidator } from '../../helpers/agent-events-profile.ts';
import { type HostScenario, runLead } from './deliver-lead/fake-host.mts';
import { FAKE_LOGIN, create } from './deliver/tracker/fake.mts';

const trackerDir = path.resolve(__dirname, 'deliver/tracker');
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);
const PBI = { number: 12, title: '[PBI] feat: leaf step', labels: ['pbi'], body: 'Tier: strong' };
const LABELS = [
  undefined,
  'agent:implementing',
  'agent:review',
  'agent:approved',
  'agent:changes',
  'agent:handover',
] as const;
/** The reason of a merge the step script performed (#1248). */
const BY_SCRIPT = 'merged by the step script (gate merge-approved: pass)';

let dir: string;
let repo: string;
let fakeDir: string;
let eventsDir: string;
const cwd = process.cwd();
const saved = { ...process.env };

const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const lines = (file: string): Record<string, unknown>[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'deliver-lead-start-'));
  const origin = path.join(dir, 'origin.git');
  repo = path.join(dir, 'repo');
  fakeDir = path.join(dir, 'fake');
  eventsDir = path.join(dir, 'events');
  mkdirSync(fakeDir);
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git(
    repo,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'a',
  );
  git(repo, 'push', '-q', origin, 'main', 'main:release/next');
  git(repo, 'remote', 'add', 'origin', origin);
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'checkout', '-q', '-b', 'release/next', '--track', 'origin/release/next');
  Object.assign(process.env, {
    FAKE_DIR: fakeDir,
    DELIVER_TRACKER_DIR: trackerDir,
    DELIVER_TICK_MS: '1',
    AGENT_EVENTS_DIR: eventsDir,
  });
  // the guard and merge-approved CLIs judge the checkout of the working directory
  process.chdir(repo);
});

afterAll(() => {
  process.chdir(cwd);
  process.env = saved;
  rmSync(dir, { recursive: true, force: true });
});

/** The run folders of the lead: an earlier run's result file is a risk level the next run reads. */
const runFolders = () => path.join(repo, '.git/deliver');
beforeEach(() => {
  for (const name of readdirSync(fakeDir)) rmSync(path.join(fakeDir, name), { force: true });
  rmSync(runFolders(), { recursive: true, force: true });
});

/** The open pull request of #12 (`pr-12`, the fake's #112 at `abc123`). */
const openPull = () => writeFileSync(path.join(fakeDir, 'pr-12'), '');
/** The result file an earlier run left: a risk level of the pull request. */
const earlierResult = (level: string) => {
  const earlier = path.join(runFolders(), 'earlier-run');
  mkdirSync(earlier, { recursive: true });
  writeFileSync(path.join(earlier, '12.result.json'), JSON.stringify({ risk: { level } }));
};
/** The comment of the loop's mark on #112: `markBody` as the loop writes it. */
const mark = (verdict: 'approve' | 'changes', risk = 'low') => ({
  login: FAKE_LOGIN,
  body: markBody(
    {
      verdict,
      findings:
        verdict === 'changes'
          ? [{ severity: 'blocking', file: 'src/a.ts', summary: 'off by one' }]
          : [],
      unmet: [],
    },
    'abc123',
    risk,
  ),
});

/**
 * A start of #12 with `label` in a run of its own, driven to its end (or `max` actions) by the scripted host. Every
 * action is asked twice and must not change on the repeat.
 */
async function start(
  label: string | undefined,
  {
    tracker = {},
    host = {},
    max = 40,
  }: { tracker?: object; host?: HostScenario; max?: number } = {},
) {
  writeFileSync(
    path.join(fakeDir, 'scenario.json'),
    JSON.stringify({
      items: [],
      repositories: {
        'fake/repo': { issues: [{ ...PBI, labels: ['pbi', ...(label ? [label] : [])] }] },
      },
      ...tracker,
    }),
  );
  const calls: string[] = [];
  const gates = Object.fromEntries(
    Object.entries(GATES).map(([name, gate]) => [
      name,
      (...args: unknown[]) => {
        calls.push(name);
        return (gate as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as unknown as LeafGates;
  const run = uuid7();
  const context = { cwd: repo, selection: {}, trustAuthors: false };
  const fake = create({ ...context, base: 'release/next' });
  let clock = Date.parse('2026-12-01T12:00:00Z');
  let report;
  const actions: Action[] = [];
  try {
    report = (
      await runLead(
        (result) =>
          leafStep({
            now: () => clock,
            tracker: fake,
            trackerAt: (base) => (base === 'release/next' ? fake : create({ ...context, base })),
            events: eventsDir,
            issue: 12,
            run,
            result,
            cwd: repo,
            layers: [],
            gates,
          }),
        { fakeDir, scenario: host, max, onWait: (timeout) => (clock += timeout * 1000) },
        async (action, again) => {
          actions.push(action);
          expect(await again()).toEqual(action);
        },
      )
    ).report;
  } catch (error) {
    if (!String(error).includes('no end after')) throw error;
  }
  return {
    report,
    actions,
    calls,
    events: lines(path.join(eventsDir, `${run}.jsonl`)) as ProfileEvent[],
    merges: lines(path.join(fakeDir, 'merges.jsonl')),
    stages: lines(path.join(fakeDir, 'stages.jsonl')).map((line) => line.stage),
  };
}

const roles = (actions: Action[]) =>
  actions.flatMap((a) => (a.do === 'start-worker' ? [a.role] : []));

describe('a start follows the tracker, whatever the agent:* label (#1312)', () => {
  it.each(LABELS)('no open pull request, label %s: the implementer', async (label) => {
    const out = await start(label);
    expect(roles(out.actions)).toEqual(['implementer', 'reviewer']);
    expect(out.actions[0]).toMatchObject({ role: 'implementer', name: 'issue-12-implement' });
    // every `agent:*` label is removed at the start and after the merge (ADR 0017)
    expect(out.stages).toEqual([null, null]);
    expect(out.report).toMatchObject({ outcome: 'merged', reason: BY_SCRIPT });
    expect(out.events.filter((e) => (e.step as { name?: string })?.name === 'resume')).toEqual([]);
    profile.expectRun(out.events);
  });

  it.each(LABELS)('an open pull request, label %s: the reviewer at its head', async (label) => {
    openPull();
    earlierResult('low');
    const out = await start(label);
    expect(out.actions[0]).toMatchObject({
      do: 'start-worker',
      role: 'reviewer',
      name: 'issue-12-review-1',
      head: 'abc123',
    });
    expect(roles(out.actions)).toEqual(['reviewer']);
    // agent:handover too: the start is the person's decision, the label is removed
    expect(out.stages).toEqual([null, null]);
    const implement = out.events.find(
      (e) => e.type === 'step.started' && (e.step as { name?: string }).name === 'implement',
    );
    expect(implement).toMatchObject({ deliver: { resumed: 'pull-request' } });
    expect(out.report).toMatchObject({ outcome: 'merged', reason: BY_SCRIPT });
    expect(out.merges).toEqual([
      { pull: 112, head: 'abc123', base: 'release/next', title: 'fake #112' },
    ]);
    profile.expectRun(out.events);
  });

  it.each(LABELS)('a merged pull request, label %s: delivered, no worker', async (label) => {
    const out = await start(label, { tracker: { mergedBefore: [12] } });
    expect(out.actions).toMatchObject([
      { do: 'end', report: { outcome: 'merged', reason: 'already merged' } },
    ]);
    expect(out.calls).not.toContain('mergeApproved');
    expect(out.merges).toEqual([]);
    expect(out.stages).toEqual([null]);
    profile.expectRun(out.events);
  });
});

describe('a start uses no verdict of before, a mark only raises the risk (ADR 0013)', () => {
  it.each([
    ['approve', 'agent:approved'],
    ['changes', 'agent:changes'],
  ] as const)(
    'a %s mark for the head: reviewed once more, never fixed or merged on it',
    async (verdict, label) => {
      openPull();
      earlierResult('low');
      const out = await start(label, { tracker: { pullComments: { 112: [mark(verdict)] } } });
      expect(roles(out.actions)).toEqual(['reviewer']);
      expect(out.report).toMatchObject({ outcome: 'merged', reason: BY_SCRIPT });
    },
  );

  it('an approve mark alone is no risk level: reviewed, then handed over', async () => {
    openPull();
    const out = await start('agent:approved', {
      tracker: { pullComments: { 112: [mark('approve')] } },
    });
    expect(roles(out.actions)).toEqual(['reviewer']);
    expect(out.report).toMatchObject({ outcome: 'ended', gate: 'merge-approved', result: 'owner' });
    expect(out.report!.reason).toMatch(/no risk level/);
    expect(out.merges).toEqual([]);
  });

  it('a high mark raises a low result file: reviewed, then handed over', async () => {
    openPull();
    earlierResult('low');
    const out = await start('agent:approved', {
      tracker: { pullComments: { 112: [mark('approve', 'high')] } },
    });
    expect(roles(out.actions)).toEqual(['reviewer']);
    expect(out.report).toMatchObject({ outcome: 'ended', result: 'owner' });
    expect(out.report!.reason).toMatch(/risk high/);
    expect(out.merges).toEqual([]);
  });
});
