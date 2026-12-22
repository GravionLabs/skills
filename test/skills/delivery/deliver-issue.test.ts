// deliver: `deliverIssue` of `scripts/loop/issue.mts` (#1770) with a fake GitHub, a fake session and a fake clock. One
// case per row of the state table of ADR 0029, then the rules of the issue: budget, tiers, files, restart, approval,
// green checks, base red, merge refusals, the time limit and needs you.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BUDGET,
  GREEN_SPAN_MS,
  MERGE_LIMIT_MS,
  POLL_MAX_MS,
  POLL_MS,
  type RunSession,
  deliverIssue,
} from '../../../skills/delivery/deliver/scripts/loop/issue.mts';
import {
  type GhRun,
  addCount,
  createGitHub,
  ghBudget,
  noCounts,
} from '../../../skills/delivery/deliver/scripts/loop/github.mts';
import { SKILL_DIR } from '../../../skills/delivery/deliver/scripts/skill-path.mts';
import {
  BASE,
  Crash,
  type FakeGitHub,
  FakeSessions,
  fail,
  pass,
  sha,
  world,
} from './deliver/issue-fakes.ts';

const root = mkdtempSync(path.join(tmpdir(), 'deliver-issue-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let runs = 0;
const running = (name: string) => ({ name, state: 'pending' as const, url: 'u' });
const fresh = () => world(path.join(root, String(++runs)));
/** GitHub refuses to enable auto-merge: the loop merges by itself (#1834). */
const refuse = (gh: FakeGitHub) =>
  gh.autoMergeAnswers.push({ ok: false, reason: 'Auto merge is not allowed for this repository' });

/** The value of `--<flag> <path>` in the prompt of a session. */
const flag = (prompt: string, name: string) =>
  new RegExp(`--${name} ([^\\s\`]+)`).exec(/`(\/deliver[^`]*)`/.exec(prompt)?.[1] ?? '')?.[1];

const headOf = (nr: number) => String(nr).padStart(40, 'c');

/**
 * `deliverIssue` of `issues` at once over `createGitHub` and a fake `gh`: each has the open pull request `nr + 88` at
 * `headOf(nr)`, its review approves, auto-merge goes on, and GitHub merges it after the third read of its pending checks.
 */
async function autoMergeOverGh(issues: number[]) {
  const at = '2026-12-15T08:00:00Z';
  const of = issues.map((nr) => ({
    nr,
    pull: nr + 88,
    head: headOf(nr),
    auto: false,
    merged: false,
    polls: 0,
  }));
  const merges: string[][] = [];
  const poll = (p: (typeof of)[number]) => ((p.merged = ++p.polls === 3), { state: 'PENDING' });
  const view = (p: (typeof of)[number]) => ({
    state: p.merged ? 'MERGED' : 'OPEN',
    headRefOid: p.head,
    mergeable: 'MERGEABLE',
    autoMergeRequest: p.auto ? { enabledAt: at } : null,
  });
  const rest = (p: (typeof of)[number]) => ({
    number: p.pull,
    html_url: `u/${p.pull}`,
    state: p.merged ? 'closed' : 'open',
    merged_at: p.merged ? at : null,
    closed_at: p.merged ? at : null,
    body: `Closes #${p.nr}`,
    head: { ref: `feat/${p.nr}-t`, sha: p.head, repo: { full_name: 'o/r' } },
    base: { ref: BASE },
  });
  const deleted: string[] = [];
  const gh: GhRun = async (args) => {
    const [command, route = '', number] = args;
    if (args[2] === 'DELETE' && args[3]!.includes('/git/refs/')) deleted.push(args[3]!);
    const query = args.at(-1)!;
    const pull = of.find((p) => String(p.pull) === number);
    if (command === 'pr' && route === 'view')
      return JSON.stringify({ ...view(pull!), commits: [{ oid: pull!.head, committedDate: at }] });
    if (command === 'pr' && route === 'merge') {
      merges.push(args);
      pull!.auto = true;
      return '';
    }
    if (route === 'graphql' && query.includes('checkState')) {
      const rollup = poll(of.find((p) => query.includes(p.head))!);
      return JSON.stringify({ data: { checkState: { object: { statusCheckRollup: rollup } } } });
    }
    if (route === 'graphql') {
      const asked = of.filter((p) => query.includes(`p${p.pull}:`));
      const commit = (p: (typeof of)[number]) => ({
        oid: p.head,
        committedDate: at,
        statusCheckRollup: poll(p),
        status: null,
        checkSuites: { totalCount: 0, nodes: [] },
      });
      const pulls = asked.map((p) => [
        `p${p.pull}`,
        { ...view(p), commits: { nodes: [{ commit: commit(p) }] } },
      ]);
      return JSON.stringify({ data: { pulls: Object.fromEntries(pulls), rateLimit: { cost: 1 } } });
    }
    if (route.endsWith('/parent'))
      throw Object.assign(new Error('gh'), { stderr: 'gh: Not Found (HTTP 404)' });
    const issue = of.find((p) => route.endsWith(`/issues/${p.nr}`));
    if (issue)
      return JSON.stringify({
        number: issue.nr,
        title: '[PBI] feat(x): t',
        body: '- [ ] it works',
        state: 'open',
        labels: [],
        created_at: at,
      });
    if (route.includes('pulls?state=open'))
      return JSON.stringify(of.filter((p) => !p.merged).map(rest));
    if (route.includes('pulls?state=closed'))
      return JSON.stringify(of.filter((p) => p.merged).map(rest));
    if (route.includes('/events')) return '[]';
    if (route.includes('/rules/branches/'))
      return JSON.stringify([
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: [{ context: 'ci' }] },
        },
      ]);
    if (route === 'repos/o/r') return JSON.stringify({ default_branch: 'main' });
    return '';
  };
  const counts = noCounts();
  const github = createGitHub({
    repo: 'o/r',
    gh,
    budget: ghBudget((kind, route, token, n) => addCount(counts, kind, route, token, n)),
    // the window ends once every issue has gone as far as it can
    sleep: () => new Promise((done) => setImmediate(done)),
  });
  const ends = await Promise.all(
    issues.map((nr) => {
      const approve = {
        verdict: 'approve',
        findings: [],
        unmet: [],
        head: headOf(nr),
        comment: 'ok',
      };
      const session = (async () => ({ ok: true, value: approve })) as RunSession;
      return deliverIssue({ ...fresh().input, issue: nr, github, session });
    }),
  );
  return { counts, merges, ends, deleted };
}

describe('deliverIssue: the state table', () => {
  it('ready -> working -> reviewing -> merging -> merged: merges exactly the reviewed commit', async () => {
    const { gh, sessions, worktrees, input } = fresh();
    const end = await deliverIssue(input);
    expect(end).toEqual({ end: 'merged', pull: 100 });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['worker', 'review']);
    const head = gh.prs[0]!.head;
    expect(gh.merges).toEqual([{ number: 100, commit: head, method: 'squash' }]);
    expect(gh.closedIssue).toBe(true);
    expect(gh.issueText.labels).not.toContain('agent:handover');
    expect(worktrees.removed).toBe(1);
    expect(worktrees.placed).toEqual([
      { branch: BASE },
      { branch: 'feat/12-a-thing', commit: head },
    ]);
    expect(gh.pullComments).toEqual([{ number: 100, body: 'approve: fine' }]);
  });

  it('working -> reviewing: an open pull request goes to the review, no worker', async () => {
    const { gh, sessions, input } = fresh();
    gh.push();
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['review']);
  });

  it('reviewing -> working: changes start a worker with the verdict as its review file', async () => {
    const { gh, sessions, input } = fresh();
    sessions.reviews.push(FakeSessions.changes);
    await deliverIssue(input);
    expect(sessions.calls.map((c) => c.kind)).toEqual(['worker', 'review', 'worker', 'review']);
    const file = flag(sessions.of('worker')[1]!.input.prompt, 'review-file')!;
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ verdict: 'changes' });
    expect(gh.merges[0]!.commit).toBe(gh.prs[0]!.head);
  });

  it.each([
    ['a red check', 'red'],
    ['a conflict', 'conflict'],
  ])('merging -> working: %s starts a worker with the cause', async (_name, kind) => {
    const { gh, sessions, input } = fresh();
    gh.push();
    const first = gh.prs[0]!;
    if (kind === 'red') gh.checksOf.set(first.head, [pass('lint'), fail('test')]);
    else first.mergeable = 'CONFLICTING';
    sessions.workers.push((g) => {
      first.mergeable = 'MERGEABLE';
      return FakeSessions.pr(g);
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['review', 'worker', 'review']);
    const cause = readFileSync(
      flag(sessions.of('worker')[0]!.input.prompt, 'review-file')!,
      'utf8',
    );
    expect(cause).toContain(
      kind === 'red' ? 'log of test: error TS2322' : 'conflicts with release/next',
    );
  });

  it('merging -> reviewing: a commit after the approval is reviewed again before the merge', async () => {
    const { gh, sessions, clock, input } = fresh();
    let pushed = false;
    clock.onSleep = () => {
      if (!pushed) gh.push();
      pushed = true;
    };
    await deliverIssue(input);
    expect(sessions.of('review')).toHaveLength(2);
    expect(gh.merges).toEqual([expect.objectContaining({ commit: gh.prs[0]!.head })]);
  });

  it('any -> needs you: a question of the worker removes ready, no pull request', async () => {
    const { gh, sessions, input } = fresh();
    sessions.workers.push(FakeSessions.question);
    expect(await deliverIssue(input)).toEqual({
      end: 'needs you',
      reason: 'the worker asks: which format?',
    });
    expect(gh.issueText.labels).toEqual(['pbi', 'agent:handover']);
    expect(gh.comments).toHaveLength(1);
    expect(gh.comments[0]!.body.split('\n')[0]).toBe('<!-- deliver-handover: 2026-12-15 -->');
  });
});

describe('deliverIssue: budget and tiers', () => {
  it('gives at most 5 worker sessions, a session without a result counts; 1-3 on the issue tier, 4-5 strong', async () => {
    const { gh, sessions, worktrees, input } = fresh();
    sessions.workers.push(FakeSessions.none, FakeSessions.pr);
    sessions.reviews.push(...Array(4).fill(FakeSessions.changes));
    const end = await deliverIssue(input);
    expect(end).toMatchObject({ end: 'needs you' });
    expect((end as { reason: string }).reason).toMatch(/budget of 5 worker sessions/);
    expect(sessions.of('worker').map((c) => c.input.model)).toEqual([
      'implement-fast',
      'implement-fast',
      'implement-fast',
      'implement-strong',
      'implement-strong',
    ]);
    expect(sessions.of('worker')).toHaveLength(BUDGET);
    expect(sessions.of('review').every((c) => c.input.model === 'review-strong')).toBe(true);
    expect(gh.merges).toEqual([]);
    expect(worktrees.removed).toBe(0);
  });

  it('runs the standard tier without a Tier: line', async () => {
    const { gh, sessions, input } = fresh();
    gh.issueText.body = 'no tier';
    await deliverIssue(input);
    expect(sessions.of('worker')[0]!.input.model).toBe('implement-standard');
  });

  it('repeats a review without a valid verdict once, then needs you', async () => {
    const { gh, sessions, input } = fresh();
    gh.push();
    sessions.reviews.push(FakeSessions.none, FakeSessions.approve);
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });

    const second = fresh();
    second.gh.push();
    second.sessions.reviews.push(FakeSessions.none, FakeSessions.none);
    const end = await deliverIssue(second.input);
    expect((end as { reason: string }).reason).toMatch(/no valid verdict twice/);
    expect(second.sessions.calls).toHaveLength(2);
  });
});

describe('deliverIssue: the files of the sessions', () => {
  it('hands the issue as a file to every session, the Feature and the verdict before to the review', async () => {
    const { sessions, input } = fresh();
    sessions.reviews.push(FakeSessions.changes);
    await deliverIssue(input);
    for (const call of sessions.of('worker')) {
      const file = flag(call.input.prompt, 'issue-file')!;
      expect(readFileSync(file, 'utf8')).toContain('it works');
      expect(call.input.prompt).not.toContain('--json');
    }
    // the review carries the criteria, the Feature and the verdict before in its brief (#1804)
    const [first, second] = sessions.of('review').map((c) => c.input.prompt);
    expect(first).toContain('- [ ] it works');
    expect(first).toContain('# Feature (context only)\n\n# #3 [Feature] things\n\nscope');
    expect(first).not.toContain('# Verdict before');
    expect(second).toContain('# Verdict before');
    expect(second).toContain('the test is missing');
  });

  it('reads the issue once and gives no --feature-file without a parent', async () => {
    const { gh, sessions, input } = fresh();
    gh.feature = undefined;
    const names: string[] = [];
    gh.onCall = (name) => names.push(name);
    await deliverIssue(input);
    expect(names.filter((n) => n === 'issue')).toHaveLength(1);
    expect(sessions.of('review')[0]!.input.prompt).not.toContain('# Feature');
  });
});

describe('deliverIssue: restart', () => {
  it('goes on from the pull request after an end at every step, and merges only a commit it reviewed', async () => {
    for (let stopAt = 1; ; stopAt++) {
      const { gh, sessions, clock, input } = fresh();
      let steps = 0;
      const tick = () => {
        if (++steps === stopAt) throw new Crash(`stop at ${stopAt}`);
      };
      sessions.onCall = tick;
      clock.onSleep = tick;
      gh.onCall = (name) => {
        if (name === 'merge' || name === 'comment') tick();
      };
      const first = await deliverIssue(input).catch((error: unknown) => {
        if (error instanceof Crash) return undefined;
        throw error;
      });
      if (first) break;
      steps = -Infinity;
      expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
      expect(gh.prs).toHaveLength(1);
      const reviewed = sessions.of('review').length;
      expect(reviewed).toBeGreaterThan(0);
      expect(gh.merges.at(-1)!.commit).toBe(gh.prs[0]!.head);
      expect(stopAt).toBeLessThan(20);
    }
  });
});

describe('deliverIssue: checks and merge', () => {
  it('merges only after two green reads 60 s apart, never without a check', async () => {
    const { gh, clock, input } = fresh();
    gh.push();
    const head = gh.prs[0]!.head;
    const reads: number[] = [];
    let polls = 0;
    gh.checksOf.set(head, []);
    clock.onSleep = () => {
      polls++;
      if (polls === 3) gh.checksOf.set(head, [pass('a'), pass('b')]);
    };
    gh.onCall = (name) => {
      if (name === 'checks') reads.push(clock.now());
      if (name === 'merge') reads.push(-clock.now());
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    const merged = -reads.at(-1)!;
    const firstGreen = reads[3]!;
    expect(merged - firstGreen).toBeGreaterThanOrEqual(GREEN_SPAN_MS);
  });

  it.each([
    ['every required check passed', [pass('ci'), pass('lint')]],
    ['a check that is not required still runs', [pass('ci'), pass('lint'), running('e2e')]],
  ])('merges at the first read when %s (#1805)', async (_name, checks) => {
    const { gh, clock, input } = fresh();
    gh.required = ['ci', 'lint'];
    refuse(gh);
    gh.checksOf.set(gh.push().head, checks);
    const start = clock.now();
    let reads = 0;
    gh.onCall = (name) => {
      if (name === 'checks') reads++;
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(reads).toBe(1);
    expect(clock.now()).toBe(start);
  });

  it.each([
    ['is missing', [pass('ci')]],
    ['has the name of no check', [pass('ci'), pass('lint / node')]],
  ])('keeps the two reads when a required check %s (#1805)', async (_name, checks) => {
    const { gh, clock, input } = fresh();
    gh.required = ['ci', 'lint'];
    refuse(gh);
    gh.checksOf.set(gh.push().head, checks);
    const start = clock.now();
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(clock.now() - start).toBe(GREEN_SPAN_MS);
  });

  it('waits for a required check that runs and merges at the read that finds it passed (#1805)', async () => {
    const { gh, clock, input } = fresh();
    gh.required = ['ci'];
    refuse(gh);
    const head = gh.push().head;
    gh.checksOf.set(head, [running('ci')]);
    const start = clock.now();
    clock.onSleep = () => {
      gh.checksOf.set(head, [pass('ci')]);
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(clock.now() - start).toBe(POLL_MS);
  });

  it('backs off to 180 s while a refused merge stays unchanged', async () => {
    const { gh, clock, input } = fresh();
    gh.required = ['ci'];
    refuse(gh);
    gh.push();
    gh.mergeAnswers.push(...Array(4).fill({ ok: false, reason: 'review required' }));
    const sleeps: number[] = [];
    clock.sleep = async (ms) => {
      sleeps.push(ms);
      clock.at += ms;
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sleeps).toEqual([POLL_MS, 2 * POLL_MS, POLL_MAX_MS, POLL_MAX_MS]);
  });

  it('reads every 60 s without backoff while the checks run (#1805)', async () => {
    const { gh, clock, input } = fresh();
    gh.push();
    const head = gh.prs[0]!.head;
    gh.checksOf.set(head, [{ name: 'ci', state: 'pending', url: 'u' }]);
    const sleeps: number[] = [];
    clock.sleep = async (ms) => {
      sleeps.push(ms);
      clock.at += ms;
      if (sleeps.length === 5) gh.checksOf.set(head, [pass('ci')]);
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sleeps).toEqual(Array(6).fill(POLL_MS));
  });

  it('reads the checks again only for a new head, a pending check or the second green read', async () => {
    const { gh, clock, input } = fresh();
    gh.push();
    gh.prs[0]!.mergeable = 'UNKNOWN';
    let sleeps = 0;
    clock.onSleep = () => {
      if (++sleeps === 5) gh.prs[0]!.mergeable = 'MERGEABLE';
    };
    let reads = 0;
    gh.onCall = (name) => {
      if (name === 'checks') reads++;
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sleeps).toBe(5);
    expect(reads).toBe(2);
  });

  it('reads the checks again after a refused merge: a check run again and red starts a worker', async () => {
    const { gh, sessions, input } = fresh();
    gh.push();
    const head = gh.prs[0]!.head;
    gh.mergeAnswers.push({
      ok: false,
      reason: 'Required status check "ci" is failing',
    });
    gh.onCall = (name) => {
      if (name === 'merge' && gh.merges.length === 0) gh.checksOf.set(head, [fail('ci')]);
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['review', 'worker', 'review']);
    const cause = readFileSync(
      flag(sessions.of('worker')[0]!.input.prompt, 'review-file')!,
      'utf8',
    );
    expect(cause).toMatch(/# Red checks[\s\S]*## ci/);
    expect(gh.merges.map((m) => m.commit)).toEqual([head, gh.prs[0]!.head]);
  });

  it('a check red on the base too starts no session and names the check', async () => {
    const { gh, sessions, input } = fresh();
    gh.push();
    gh.checksOf.set(gh.prs[0]!.head, [pass('lint'), fail('e2e')]);
    gh.checksOf.set(gh.baseTip, [fail('e2e')]);
    const end = await deliverIssue(input);
    expect(end).toMatchObject({ end: 'needs you' });
    expect((end as { reason: string }).reason).toMatch(/red on release\/next too: e2e/);
    expect(sessions.calls.map((c) => c.kind)).toEqual(['review']);
  });

  it('tries a refused merge again and waits on mergeable UNKNOWN', async () => {
    const { gh, sessions, clock, input } = fresh();
    gh.push();
    gh.prs[0]!.mergeable = 'UNKNOWN';
    let sleeps = 0;
    clock.onSleep = () => {
      if (++sleeps === 3) gh.prs[0]!.mergeable = 'MERGEABLE';
    };
    gh.mergeAnswers.push({ ok: false, reason: 'Required status check "deploy" is expected' });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(gh.merges).toHaveLength(2);
    expect(sessions.of('worker')).toHaveLength(0);
  });

  it('needs you 60 minutes after the last change of the pull request, not after the approval', async () => {
    const { gh, sessions, worktrees, clock, input } = fresh();
    gh.push();
    const changed = clock.now();
    gh.checksOf.set(gh.prs[0]!.head, [{ name: 'ci', state: 'pending', url: 'u' }]);
    // the review takes 40 minutes: 20 are left for the merge
    sessions.reviews.push((g) => {
      clock.at += 40 * 60_000;
      return FakeSessions.approve(g);
    });
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(/no merge of #100 within 60 minutes/);
    expect(clock.now() - changed).toBeGreaterThanOrEqual(MERGE_LIMIT_MS);
    expect(clock.now() - changed).toBeLessThan(MERGE_LIMIT_MS + 60_000);
    expect(worktrees.removed).toBe(0);
    expect(gh.issueText.labels).toContain('agent:handover');
  });
});

describe('deliverIssue: auto-merge (#1834)', () => {
  /** A world with a required check on the base and the order of sessions and auto-merge calls. */
  const armed = () => {
    const w = fresh();
    w.gh.required = ['ci'];
    const order: string[] = [];
    w.gh.onCall = (name) => {
      if (/AutoMerge|^merge$|^checks$/.test(name)) order.push(name);
    };
    w.sessions.onCall = (kind) => order.push(kind);
    return { ...w, order };
  };

  it('hands the approved commit to auto-merge once and reads only the combined state while it runs', async () => {
    const { gh, clock, order, input } = armed();
    const head = gh.push().head;
    gh.checksOf.set(head, [running('ci')]);
    let sleeps = 0;
    clock.onSleep = () => {
      if (++sleeps === 3) gh.checksOf.set(head, [pass('ci')]);
    };
    expect(await deliverIssue(input)).toEqual({ end: 'merged', pull: 100 });
    expect(gh.autoMergeCalls).toEqual([`enable ${head}`]);
    expect(gh.autoMerged).toEqual([{ number: 100, commit: head, method: 'squash' }]);
    expect(gh.merges).toEqual([]);
    expect(order).toEqual(['review', 'enableAutoMerge']);
    expect(gh.closedIssue).toBe(true);
  });

  it.each([
    ['a red check', 'red'],
    ['a conflict', 'conflict'],
  ])('%s turns auto-merge off before the worker and a new approval on again', async (_n, kind) => {
    const { gh, sessions, clock, order, input } = armed();
    const first = gh.push();
    const approved = first.head;
    gh.checksOf.set(approved, [running('ci')]);
    let sleeps = 0;
    clock.onSleep = () => {
      if (++sleeps > 1) return;
      if (kind === 'red') gh.checksOf.set(approved, [pass('lint'), fail('ci')]);
      else first.mergeable = 'CONFLICTING';
    };
    sessions.workers.push((g) => {
      first.mergeable = 'MERGEABLE';
      return FakeSessions.pr(g);
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    // red: the single checks once, then those of the base after auto-merge is off
    const red = kind === 'red' ? ['checks', 'disableAutoMerge', 'checks'] : ['disableAutoMerge'];
    expect(order).toEqual([
      'review',
      'enableAutoMerge',
      ...red,
      'worker',
      'review',
      'enableAutoMerge',
    ]);
    expect(gh.autoMergeCalls).toEqual([`enable ${approved}`, 'disable', `enable ${first.head}`]);
    expect(gh.autoMerged).toEqual([expect.objectContaining({ commit: first.head })]);
    const cause = readFileSync(
      flag(sessions.of('worker')[0]!.input.prompt, 'review-file')!,
      'utf8',
    );
    expect(cause).toContain(kind === 'red' ? 'log of ci: error TS2322' : 'conflicts with');
    if (kind === 'conflict')
      expect(cause).toContain('conflicting Markdown file keep the content of both sides');
  });

  it('turns auto-merge off for a head that is not the approved commit and reviews it', async () => {
    const { gh, sessions, clock, order, input } = armed();
    const approved = gh.push().head;
    gh.checksOf.set(approved, [running('ci')]);
    let foreign = '';
    clock.onSleep = () => {
      if (foreign) return;
      // a person pushes while auto-merge waits; the new head is still unchecked
      foreign = gh.push().head;
      gh.checksOf.set(foreign, [running('ci')]);
    };
    sessions.reviews.push(FakeSessions.approve, (g) => {
      // the review sees auto-merge off: the green head is not merged before it approves
      gh.checksOf.set(foreign, [pass('ci')]);
      expect(gh.prs[0]!.state).toBe('open');
      return FakeSessions.approve(g);
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(order).toEqual([
      'review',
      'enableAutoMerge',
      'disableAutoMerge',
      'review',
      'enableAutoMerge',
    ]);
    expect(gh.autoMerged).toEqual([expect.objectContaining({ commit: foreign })]);
  });

  it('a restart turns an auto-merge it finds off, reviews and enables it again', async () => {
    const { gh, order, input } = armed();
    const pull = gh.push();
    pull.autoMerge = 'squash';
    gh.checksOf.set(pull.head, [running('ci')]);
    gh.onCall = (name) => {
      if (/AutoMerge/.test(name)) order.push(name);
      if (name === 'enableAutoMerge') gh.checksOf.set(pull.head, [pass('ci')]);
    };
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(order).toEqual(['disableAutoMerge', 'review', 'enableAutoMerge']);
  });

  it('turns auto-merge off when it needs you 60 minutes after the last change', async () => {
    const { gh, input } = armed();
    gh.checksOf.set(gh.push().head, [running('ci')]);
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(/no merge of #100 within 60 minutes/);
    expect(gh.autoMergeCalls).toEqual([`enable ${gh.prs[0]!.head}`, 'disable']);
    expect(gh.prs[0]!.state).toBe('open');
  });

  it('counts no check-run, status or workflow-run route while auto-merge waits, over a fake gh', async () => {
    const { counts, merges, ends, deleted } = await autoMergeOverGh([12]);
    expect(ends).toEqual([{ end: 'merged', pull: 100 }]);
    expect(deleted).toEqual(['repos/o/r/git/refs/heads/feat/12-t']);
    // the branch name is in no route key
    expect(counts.byRoute['repos/{repo}/git/refs/*']?.calls).toBe(1);
    expect(merges).toEqual([
      [
        'pr',
        'merge',
        '100',
        '--repo',
        'o/r',
        '--auto',
        '--squash',
        '--match-head-commit',
        headOf(12),
      ],
    ]);
    expect(
      Object.keys(counts.byRoute).filter((k) => /check-runs|statuses|actions/.test(k)),
    ).toEqual([]);
    expect(counts.byRoute['graphql:checkState']?.calls).toBe(3);
    // one waiting issue reads its pull request alone, as before (#1835)
    expect(counts.byRoute['graphql:pulls']).toBeUndefined();
    expect(counts.byRoute['pr view']?.calls).toBe(4);
  });

  it('reads the pull requests of issues waiting at once in one GraphQL query per round, not one read each (#1835)', async () => {
    const { counts, merges, ends } = await autoMergeOverGh([12, 13, 14]);
    expect(ends).toEqual([100, 101, 102].map((pull) => ({ end: 'merged', pull })));
    expect(merges.map((m) => m[2])).toEqual(['100', '101', '102']);
    // each round one query for all three: the read before the review, then the waits until GitHub merges
    expect(counts.byRoute['graphql:pulls']?.calls).toBe(3);
    expect(counts.byRoute['graphql:pulls']?.points).toBe(3);
    expect(counts.byRoute['pr view']).toBeUndefined();
    expect(counts.byRoute['graphql:checkState']).toBeUndefined();
  });

  it.each([
    ['no required check', false],
    ['a refused auto-merge', true],
  ])('with %s, the loop merges the approved commit by itself', async (_n, required) => {
    const { gh, input } = fresh();
    if (required) {
      gh.required = ['ci'];
      refuse(gh);
    }
    const head = gh.push().head;
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(gh.merges).toEqual([{ number: 100, commit: head, method: 'squash' }]);
    expect(gh.autoMergeCalls).toEqual(required ? [`enable ${head}`] : []);
    expect(gh.autoMerged).toEqual([]);
  });
});

describe('deliverIssue: the head branch after the merge (#1815)', () => {
  const branch = 'feat/12-a-thing';

  it.each([
    ['the loop merged', false],
    ['auto-merge merged', true],
  ])('is deleted when %s', async (_n, required) => {
    const { gh, input } = fresh();
    if (required) gh.required = ['ci'];
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(gh.deletedBranches).toEqual([branch]);
  });

  it.each([
    ['head', { head: branch, base: 'main' }],
    ['base', { head: 'feat/13-on-top', base: branch }],
  ])('is kept when another open pull request has it as %s', async (_n, other) => {
    const { gh, input } = fresh();
    gh.others.push(other);
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(gh.deletedBranches).toEqual([]);
  });

  it('is kept when the pull request is only found merged', async () => {
    const { gh, input } = fresh();
    gh.push().state = 'merged';
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(gh.deletedBranches).toEqual([]);
  });

  it('is one log line when the delete fails, never a needs you', async () => {
    const { gh, input } = fresh();
    gh.onCall = (name) => {
      if (name === 'deleteBranch')
        throw Object.assign(new Error('Command failed: gh'), {
          stderr: 'gh: Reference does not exist (HTTP 422)\nmore',
        });
    };
    const lines: string[] = [];
    const end = await deliverIssue({ ...input, log: (text) => lines.push(text) });
    expect(end).toEqual({ end: 'merged', pull: 100 });
    expect(lines.filter((l) => l.includes(branch))).toEqual([
      `#12 branch ${branch} not deleted: gh: Reference does not exist (HTTP 422)`,
    ]);
    expect(gh.comments).toEqual([]);
  });
});

describe('deliverIssue: ends without a session', () => {
  it('closes an open issue whose pull request is merged', async () => {
    const { gh, sessions, worktrees, input } = fresh();
    gh.push().state = 'merged';
    expect(await deliverIssue(input)).toEqual({ end: 'merged', pull: 100 });
    expect(gh.closedIssue).toBe(true);
    expect(sessions.calls).toHaveLength(0);
    expect(worktrees.removed).toBe(1);
  });

  it('needs you for more than one open pull request', async () => {
    const { gh, sessions, input } = fresh();
    gh.push();
    gh.prs.push({ ...gh.prs[0]!, number: 101 });
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(
      /more than one open pull request: #100, #101/,
    );
    expect(sessions.calls).toHaveLength(0);
  });

  it.each([
    ['during the run', false],
    ['before a restart', true],
  ])('needs you for a pull request a person closed %s, no worker', async (_when, restart) => {
    const { gh, sessions, input } = fresh();
    sessions.reviews.push((g) => {
      const verdict = FakeSessions.changes(g);
      g.prs[0]!.state = 'closed';
      return verdict;
    });
    sessions.workers.push(FakeSessions.pr, FakeSessions.none);
    if (restart) {
      sessions.onCall = (kind) => {
        if (kind === 'worker' && sessions.of('worker').length === 1) throw new Crash('restart');
      };
      await expect(deliverIssue(input)).rejects.toThrow(Crash);
    }
    const workers = sessions.of('worker').length;
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(/#100 was closed without a merge/);
    if (restart) expect(sessions.of('worker')).toHaveLength(workers);
  });

  it('needs you for a worktree with unsaved work, naming it', async () => {
    const { worktrees, sessions, input } = fresh();
    worktrees.needsYou =
      'the worktree /wt/12 holds changed tracked files: save or remove that work';
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(/\/wt\/12/);
    expect(sessions.calls).toHaveLength(0);
  });

  it('a repeated needs you edits the comment of the day: one comment, one label', async () => {
    const { gh, sessions, input } = fresh();
    sessions.workers.push(FakeSessions.question);
    await deliverIssue(input);
    gh.issueText.labels.push('ready');
    sessions.workers.push(FakeSessions.question);
    await deliverIssue(input);
    expect(gh.comments).toHaveLength(1);
    expect(gh.issueText.labels.filter((l) => l === 'agent:handover')).toHaveLength(1);
  });
});

describe('a pull request of the issue into another issue branch (#1882)', () => {
  const at = '2026-12-15T08:00:00Z';
  const restPull = (number: number, head: string, base: string, merged = false) => ({
    number,
    html_url: `u/${number}`,
    state: merged ? 'closed' : 'open',
    merged_at: merged ? at : null,
    closed_at: merged ? at : null,
    body: 'Closes #12',
    head: { ref: head, sha: headOf(number), repo: { full_name: 'o/r' } },
    base: { ref: base },
  });
  /** A `gh` with open and closed lists, ETag answers for the lists, and a record of every call. */
  function listGh(open: unknown[], closed: unknown[] = []) {
    const calls: string[][] = [];
    const gh: GhRun = async (args) => {
      calls.push(args);
      const route = args[1] ?? '';
      if (args.includes('If-None-Match: "e"'))
        throw Object.assign(new Error('gh'), { stderr: 'gh: HTTP 304', stdout: '' });
      const answer = (body: unknown) => `HTTP/2.0 200 OK\nEtag: "e"\n\n${JSON.stringify(body)}`;
      if (route.includes('pulls?state=open')) return answer(open);
      if (route.includes('pulls?state=closed')) return answer(closed);
      if (route.endsWith('/issues/12')) return answer({ number: 12, created_at: at });
      if (route.includes('/events')) return answer([]);
      if (args[0] === 'pr' && route === 'view')
        return JSON.stringify({
          state: 'OPEN',
          headRefOid: 'h',
          mergeable: 'MERGEABLE',
          commits: [],
        });
      return '';
    };
    return { gh, calls };
  }

  it('finds the open pull request into feat/7-x and continues it with --base feat/7-x', async () => {
    const { gh: run, calls } = listGh([
      restPull(5, 'feat/12-a', 'feat/7-x'),
      restPull(6, 'feat/12-b', 'develop'),
      restPull(8, 'feat/13-c', 'feat/7-x'),
    ]);
    const pulls = await createGitHub({ repo: 'o/r', gh: run }).pulls(12, BASE);
    expect(pulls.map((p) => [p.number, p.base, p.state])).toEqual([[5, 'feat/7-x', 'open']]);
    expect(calls.map((c) => c[1]).filter((r) => r?.includes('/pulls?'))).toEqual([
      'repos/o/r/pulls?state=open&per_page=100',
      'repos/o/r/pulls?state=closed&sort=updated&direction=desc&per_page=100',
    ]);

    const { gh, sessions, input } = fresh();
    gh.push().base = 'feat/7-x';
    sessions.reviews.push(FakeSessions.changes);
    await deliverIssue(input);
    expect(flag(sessions.of('worker')[0]!.input.prompt, 'base')).toBe('feat/7-x');
  });

  it('a new worker goes into the base of the run', async () => {
    const { sessions, input } = fresh();
    sessions.workers.push(FakeSessions.question);
    await deliverIssue(input);
    expect(flag(sessions.of('worker')[0]!.input.prompt, 'base')).toBe(BASE);
  });

  it('a pull request merged into feat/7-x, not the base, needs you and closes nothing', async () => {
    const { gh: run } = listGh([], [restPull(5, 'feat/12-a', 'feat/7-x', true)]);
    const [found] = await createGitHub({ repo: 'o/r', gh: run }).pulls(12, BASE);
    expect([found?.number, found?.base, found?.state]).toEqual([5, 'feat/7-x', 'merged']);

    const { gh, sessions, worktrees, input } = fresh();
    Object.assign(gh.push(), { base: 'feat/7-x', state: 'merged' });
    expect(await deliverIssue(input)).toEqual({
      end: 'needs you',
      reason: `pull request #100 was merged into feat/7-x, not ${BASE}`,
    });
    expect(gh.closedIssue).toBe(false);
    expect(gh.merges).toEqual([]);
    expect(sessions.calls).toEqual([]);
    expect(worktrees.removed).toBe(0);
  });

  it('retarget sends one counted PATCH with the base and drops the cached reads of the pull requests', async () => {
    const { gh: run, calls } = listGh([restPull(5, 'feat/12-a', BASE)]);
    const counts = noCounts();
    const budget = ghBudget((kind, route, token, n) => addCount(counts, kind, route, token, n));
    const github = createGitHub({ repo: 'o/r', gh: run, budget, sleep: async () => {} });
    const openList = () => calls.filter((c) => c[1]?.includes('pulls?state=open')).at(-1);
    await github.pulls(12, BASE);
    await github.pulls(12, BASE);
    expect(openList()).toContain('If-None-Match: "e"');
    calls.length = 0;
    await github.retarget(5, 'feat/7-x');
    expect(calls).toEqual([['api', '-X', 'PATCH', 'repos/o/r/pulls/5', '-f', 'base=feat/7-x']]);
    expect(counts.byRoute['repos/{repo}/pulls/N']?.calls).toBe(1);
    await github.pulls(12, BASE);
    await github.pull(5);
    expect(openList()).not.toContain('If-None-Match: "e"');
    expect(calls.at(-1)?.slice(0, 3)).toEqual(['pr', 'view', '5']);
  });
});

describe('deliverIssue: stacked on a predecessor (ADR 0030)', () => {
  const branch = 'feat/7-x';
  /** A world stacked on #7 at `feat/7-x`, the order of sessions, retarget, base merge and merges. */
  const stacked = () => {
    const w = fresh();
    let state: 'approved' | 'merged' | 'lost' = 'approved';
    w.gh.newBase = branch;
    const order: string[] = [];
    w.gh.onCall = (name) => {
      if (/^(retarget|merge|enableAutoMerge)$/.test(name)) order.push(name);
    };
    w.sessions.onCall = (kind) => order.push(kind);
    w.worktrees.onMergeBase = () => order.push('mergeBase');
    const stack = { issue: 7, branch, predecessor: () => state };
    const set = (next: typeof state) => (state = next);
    return { ...w, input: { ...w.input, stack }, order, set };
  };
  const cause = (sessions: FakeSessions, n: number) =>
    readFileSync(flag(sessions.of('worker')[n]!.input.prompt, 'review-file')!, 'utf8');

  it.each([
    ['without required checks', []],
    ['with a required check', ['ci']],
  ])(
    'never merges nor hands to auto-merge while its base is the predecessor branch, %s',
    async (_n, required) => {
      const { gh, sessions, worktrees, clock, order, input, set } = stacked();
      gh.required = required;
      const start = clock.now();
      clock.onSleep = () => {
        // waiting for the predecessor is no missing merge: past the merge limit, still no needs you
        if (clock.now() - start > 2 * MERGE_LIMIT_MS) set('lost');
      };
      const end = await deliverIssue(input);
      expect(end).toEqual({ end: 'waiting', reason: 'stacked on #7, which needs you' });
      expect(order).toEqual(['worker', 'review']);
      expect(gh.merges).toEqual([]);
      expect(gh.autoMergeCalls).toEqual([]);
      expect(worktrees.placed[0]).toEqual({ branch });
      expect(flag(sessions.of('worker')[0]!.input.prompt, 'base')).toBe(branch);
      expect(worktrees.diffBases).toEqual([branch]);
      expect(sessions.of('review')[0]!.input.prompt).toContain(`git diff origin/${branch}...`);
    },
  );

  it('after the predecessor merged: retarget, the push of a merge commit, a review, then the merge of exactly the new head', async () => {
    const { gh, sessions, worktrees, clock, order, input, set } = stacked();
    worktrees.same = true;
    clock.onSleep = () => set('merged');
    expect(await deliverIssue(input)).toEqual({ end: 'merged', pull: 100 });
    expect(order).toEqual(['worker', 'review', 'retarget', 'mergeBase', 'review', 'merge']);
    expect(worktrees.git).toEqual([`merge --no-ff --no-edit origin/${BASE}`, 'push']);
    const [approved, head] = [sessions.of('review')[0]!, gh.prs[0]!.head];
    expect(gh.prs[0]!.base).toBe(BASE);
    expect(gh.merges).toEqual([{ number: 100, commit: head, method: 'squash' }]);
    // the approved diff against the predecessor branch equals the new one against the base: a short review
    expect(worktrees.compared).toEqual([
      { approved: sha(0x101), head, base: BASE, approvedBase: branch },
    ]);
    expect(approved.input.prompt).not.toContain('Short review');
    expect(sessions.of('review')[1]!.input.prompt).toContain('Short review');
  });

  it('a conflict of the base merge after the retarget starts a conflict worker; nothing is force-pushed or rebased', async () => {
    const { gh, sessions, worktrees, clock, order, input, set } = stacked();
    worktrees.conflicts.push(true);
    clock.onSleep = () => set('merged');
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(order).toEqual([
      'worker',
      'review',
      'retarget',
      'mergeBase',
      'worker',
      'review',
      'merge',
    ]);
    expect(sessions.of('worker')[1]!.step).toMatchObject({ kind: 'work', cause: 'conflict' });
    expect(flag(sessions.of('worker')[1]!.input.prompt, 'base')).toBe(BASE);
    expect(cause(sessions, 1)).toContain(`merge origin/${BASE} into it`);
    expect(cause(sessions, 1)).toContain('conflicts in: src/a.ts');
    expect(worktrees.git).toEqual([`merge --no-ff --no-edit origin/${BASE}`, 'merge --abort']);
    expect(worktrees.git.join(' ')).not.toMatch(/--force|-f\b|rebase/);
    expect(gh.merges.map((m) => m.commit)).toEqual([gh.prs[0]!.head]);
  });

  it('does not merge a head without the base tip of after the predecessor merge, even with green checks', async () => {
    const { gh, sessions, worktrees, clock, order, input, set } = stacked();
    worktrees.conflicts.push(true);
    clock.onSleep = () => set('merged');
    let lacking = '';
    // the conflict worker pushes a head without the base merged in
    sessions.workers.push(FakeSessions.pr, (g) => {
      const answer = FakeSessions.pr(g);
      lacking = g.prs[0]!.head;
      worktrees.lacking.add(lacking);
      gh.checksOf.set(lacking, [pass('ci')]);
      return answer;
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(order).toEqual([
      'worker',
      'review',
      'retarget',
      'mergeBase',
      'worker',
      'review',
      'mergeBase',
      'review',
      'merge',
    ]);
    expect(gh.merges.map((m) => m.commit)).toEqual([gh.prs[0]!.head]);
    expect(gh.merges.map((m) => m.commit)).not.toContain(lacking);
  });

  it('needs you, without a merge, when the base merge of the loop does not hold the tip', async () => {
    const { gh, worktrees, clock, input, set } = stacked();
    clock.onSleep = () => set('merged');
    const merge = worktrees.mergeBase.bind(worktrees);
    worktrees.mergeBase = async (...args) => {
      const pushed = await merge(...args);
      if ('head' in pushed) worktrees.lacking.add(pushed.head);
      return pushed;
    };
    const end = await deliverIssue(input);
    expect((end as { reason: string }).reason).toMatch(/does not contain/);
    expect(gh.merges).toEqual([]);
  });

  it('lost ends the issue as waiting after the running session, without agent:handover or a comment', async () => {
    const { gh, sessions, input, set } = stacked();
    sessions.workers.push((g) => {
      set('lost');
      return FakeSessions.pr(g);
    });
    expect(await deliverIssue(input)).toEqual({
      end: 'waiting',
      reason: 'stacked on #7, which needs you',
    });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['worker']);
    expect(gh.issueText.labels).not.toContain('agent:handover');
    expect(gh.comments).toEqual([]);
    expect(gh.prs[0]!.base).toBe(branch);
  });

  it('a conflict with the predecessor branch starts a worker that merges origin/<predecessor branch>', async () => {
    const { gh, sessions, input, set } = stacked();
    sessions.workers.push(FakeSessions.pr, (g) => {
      g.prs[0]!.mergeable = 'MERGEABLE';
      set('lost');
      return FakeSessions.pr(g);
    });
    sessions.reviews.push((g) => {
      g.prs[0]!.mergeable = 'CONFLICTING';
      return FakeSessions.approve(g);
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'waiting' });
    expect(sessions.of('worker')[1]!.step).toMatchObject({ cause: 'conflict' });
    expect(flag(sessions.of('worker')[1]!.input.prompt, 'base')).toBe(branch);
    expect(cause(sessions, 1)).toContain(`merge origin/${branch} into it`);
    expect(gh.merges).toEqual([]);
  });

  it('a predecessor merged before the first pull request: the worker goes into the base, no retarget', async () => {
    const { gh, sessions, worktrees, order, input, set } = stacked();
    set('merged');
    gh.newBase = BASE;
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(order).toEqual(['worker', 'review', 'merge']);
    expect(worktrees.placed[0]).toEqual({ branch: BASE });
    expect(flag(sessions.of('worker')[0]!.input.prompt, 'base')).toBe(BASE);
  });
});

describe('deliverIssue: the review (#1804)', () => {
  // an absolute path, not a link like `[x](references/x.md)` of a skill text
  const absolute = (name: string) => new RegExp(`(?:^|[\\s\`'"])/[^\\s\`]*${name}`, 'm');

  it('gives a short brief of criteria, diff and checklist and names no skill file to read', async () => {
    const { gh, sessions, input } = fresh();
    await deliverIssue(input);
    const prompt = sessions.of('review')[0]!.input.prompt;
    expect(prompt).toContain('- [ ] it works');
    expect(prompt).toContain('M\tsrc/a.ts');
    expect(prompt).toContain('+export const a = 1;');
    expect(prompt).toContain('# Checklist');
    expect(prompt).toContain(`head \`${gh.prs[0]!.head}\``);
    expect(prompt).toContain('Read no SKILL.md and no file under references/');
    expect(prompt).not.toMatch(absolute('SKILL\\.md'));
    expect(prompt).not.toMatch(absolute('references/'));
    expect(prompt).not.toContain(SKILL_DIR);
    expect(prompt).not.toContain('/deliver-review');
    // with the worktree guard and the scratch rule, short without the diff
    expect(prompt.length).toBeLessThan(6000);
  });

  it('without a readable diff, the brief tells the reviewer how to read it', async () => {
    const { gh, sessions, worktrees, input } = fresh();
    worktrees.diff = undefined;
    await deliverIssue(input);
    expect(sessions.of('review')[0]!.input.prompt).toContain(
      `git diff origin/${BASE}...${gh.prs[0]!.head}`,
    );
  });

  it.each([
    [true, 'a short review of the merge only'],
    [false, 'the full review'],
  ])('after a conflict worker, an unchanged approved diff %s gives %s', async (same) => {
    const { gh, sessions, worktrees, input } = fresh();
    worktrees.same = same;
    gh.push();
    const approved = gh.prs[0]!.head;
    gh.prs[0]!.mergeable = 'CONFLICTING';
    sessions.workers.push((g) => {
      g.prs[0]!.mergeable = 'MERGEABLE';
      return FakeSessions.pr(g);
    });
    expect(await deliverIssue(input)).toMatchObject({ end: 'merged' });
    expect(sessions.calls.map((c) => c.kind)).toEqual(['review', 'worker', 'review']);
    const head = gh.prs[0]!.head;
    expect(worktrees.compared).toEqual([{ approved, head }]);
    const prompt = sessions.of('review')[1]!.input.prompt;
    expect(sessions.of('review')[1]!.input.model).toBe('review-strong');
    expect(prompt).toContain('Read no SKILL.md');
    if (same) {
      expect(prompt).toContain('Short review');
      expect(prompt).toContain(`git diff ${approved} ${head}`);
      expect(prompt).not.toContain('# Checklist');
    } else {
      expect(prompt).not.toContain('Short review');
      expect(prompt).toContain('# Checklist');
    }
    expect(gh.merges.map((m) => m.commit)).toEqual([head]);
  });

  it('compares no diff after a worker for a review or a red check', async () => {
    const { worktrees, sessions, input } = fresh();
    sessions.reviews.push(FakeSessions.changes);
    await deliverIssue(input);
    expect(worktrees.compared).toEqual([]);
  });
});

describe('language skills of the worker brief (#1962)', () => {
  it('lists those of the checkout of the loop; without one each worker session reports it', async () => {
    const dir = path.join(root, 'language');
    const add = (...parts: string[]) => {
      mkdirSync(path.join(dir, ...parts), { recursive: true });
      writeFileSync(path.join(dir, ...parts, 'SKILL.md'), '---\n---\n');
    };
    for (const name of ['deliver', 'implementation', 'lessons']) add('home', name);
    const workerRun = async () => {
      const { input, sessions } = fresh();
      sessions.reviews.push(FakeSessions.changes);
      let missing = 0;
      await deliverIssue({
        ...input,
        skillDir: path.join(dir, 'home/deliver'),
        root: path.join(dir, 'repo'),
        onNoLanguageSkill: () => missing++,
      });
      return { missing, prompts: sessions.of('worker').map((c) => c.input.prompt) };
    };
    const without = await workerRun();
    expect(without.missing).toBe(2);
    expect(without.prompts.join()).not.toContain('Language skills');

    add('repo/.claude/skills', 'ts-test');
    const listed = await workerRun();
    expect(listed.missing).toBe(0);
    expect(listed.prompts).toHaveLength(2);
    for (const prompt of listed.prompts)
      expect(prompt).toContain(path.join(dir, 'repo/.claude/skills/ts-test/SKILL.md'));
  });
});
