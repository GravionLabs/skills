// deliver: `deliverIssue` of `scripts/loop/issue.mts` (#1770) with a fake GitHub, a fake session and a fake clock. One
// case per row of the state table of ADR 0029, then the rules of the issue: budget, tiers, files, restart, approval,
// green checks, base red, merge refusals, the time limit and needs you.
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BUDGET,
  GREEN_SPAN_MS,
  MERGE_LIMIT_MS,
  POLL_MAX_MS,
  POLL_MS,
  deliverIssue,
} from '../../../skills/delivery/deliver/scripts/loop/issue.mts';
import {
  SKILL_DIR,
  skillFile,
  skillText,
} from '../../../skills/delivery/deliver/scripts/skill-path.mts';
import { BASE, Crash, FakeSessions, fail, pass, world } from './deliver/issue-fakes.ts';

const root = mkdtempSync(path.join(tmpdir(), 'deliver-issue-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let runs = 0;
const fresh = () => world(path.join(root, String(++runs)));

/** The value of `--<flag> <path>` in the prompt of a session. */
const flag = (prompt: string, name: string) =>
  new RegExp(`--${name} ([^\\s\`]+)`).exec(/`(\/deliver[^`]*)`/.exec(prompt)?.[1] ?? '')?.[1];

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
    // the first review on the tier of the issue, every later one on strong (#1804)
    expect(sessions.of('review').map((c) => c.input.model)).toEqual([
      'review-fast',
      'review-strong',
      'review-strong',
      'review-strong',
    ]);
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
    for (const call of sessions.calls) {
      const file = flag(call.input.prompt, 'issue-file')!;
      expect(readFileSync(file, 'utf8')).toContain('it works');
      expect(call.input.prompt).not.toContain('--json');
    }
    const [first, second] = sessions.of('review');
    expect(readFileSync(flag(first!.input.prompt, 'feature-file')!, 'utf8')).toContain('scope');
    expect(flag(first!.input.prompt, 'previous')).toBeUndefined();
    expect(JSON.parse(readFileSync(flag(second!.input.prompt, 'previous')!, 'utf8'))).toMatchObject(
      {
        verdict: 'changes',
      },
    );
  });

  it('reads the issue once and gives no --feature-file without a parent', async () => {
    const { gh, sessions, input } = fresh();
    gh.feature = undefined;
    const names: string[] = [];
    gh.onCall = (name) => names.push(name);
    await deliverIssue(input);
    expect(names.filter((n) => n === 'issue')).toHaveLength(1);
    expect(flag(sessions.of('review')[0]!.input.prompt, 'feature-file')).toBeUndefined();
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

  it('waits 60 s, backs off to 180 s while nothing changes, and is back at 60 s after a change (#1792)', async () => {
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
    expect(sleeps).toEqual([POLL_MS, 2 * POLL_MS, POLL_MAX_MS, POLL_MAX_MS, POLL_MAX_MS, POLL_MS]);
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

describe('deliverIssue: the review (#1804)', () => {
  // an absolute path, not a link like `[x](references/x.md)` of a skill text
  const absolute = (name: string) => new RegExp(`(?:^|[\\s\`'"])/[^\\s\`]*${name}`, 'm');

  it('carries the rules and the result format in the brief and names no skill file to read', async () => {
    const { sessions, input } = fresh();
    await deliverIssue(input);
    const prompt = sessions.of('review')[0]!.input.prompt;
    for (const skill of ['deliver-review', 'code-review']) {
      for (const heading of ['Steps', 'Rules']) {
        const text = skillText(skillFile(skill)!, heading);
        if (text) expect(prompt).toContain(text);
      }
    }
    expect(prompt).toContain(skillText(skillFile('deliver-review')!, 'Verdict'));
    expect(prompt).toContain(skillText(skillFile('code-review')!, 'Blocking'));
    expect(prompt).toContain('Fowler smell baseline');
    expect(prompt).toContain(skillText(skillFile('ts-implementation')!, 'Review rules'));
    expect(prompt).toContain('read no SKILL.md and no file under references/');
    expect(prompt).not.toMatch(absolute('SKILL\\.md'));
    expect(prompt).not.toMatch(absolute('references/'));
    expect(prompt).toContain('`/deliver-review 12 --base release/next');
  });

  it('builds the brief from the skill files at run time, no copy is kept', async () => {
    const flat = path.join(root, 'flat');
    for (const skill of ['deliver', 'deliver-review', 'code-review', 'implementation', 'lessons'])
      cpSync(path.dirname(skillFile(skill)!), path.join(flat, skill), { recursive: true });
    appendFileSync(path.join(flat, 'code-review/SKILL.md'), '\n## Marker\n\nA rule added today.\n');
    appendFileSync(path.join(flat, 'code-review/references/smells.md'), '\nA smell added today.\n');
    const { sessions, input } = fresh();
    await deliverIssue({ ...input, skillDir: path.join(flat, 'deliver') });
    const prompt = sessions.of('review')[0]!.input.prompt;
    expect(prompt).toContain('A rule added today.');
    expect(prompt).toContain('A smell added today.');
    expect(prompt).not.toContain(SKILL_DIR);
  });

  it.each([
    ['fast', '', 'review-fast'],
    ['standard', '', 'review-standard'],
    ['strong', '', 'review-strong'],
    ['fast', '\n## Risk\n\nA defect merges unseen. Level: high.\n', 'review-strong'],
    ['fast', '\n## Risk\n\nLevel: medium.\n\n## Notes\n\nLevel: high.\n', 'review-fast'],
  ])(
    'reviews an issue of tier %s (risk %j) first on %s, then on strong',
    async (tier, risk, first) => {
      const { gh, sessions, input } = fresh();
      gh.issueText.body = `## Acceptance Criteria\n\n- [ ] it works\n\nTier: ${tier} — x\n${risk}`;
      sessions.reviews.push(FakeSessions.changes);
      await deliverIssue(input);
      expect(sessions.of('review').map((c) => c.input.model)).toEqual([first, 'review-strong']);
    },
  );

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
    expect(prompt).toContain(skillText(skillFile('deliver-review')!, 'Verdict'));
    if (same) {
      expect(prompt).toContain(`as a short review`);
      expect(prompt).toContain(`git diff ${approved} ${head}`);
      expect(prompt).not.toContain(skillText(skillFile('code-review')!, 'Blocking'));
    } else {
      expect(prompt).not.toContain('as a short review');
      expect(prompt).toContain(skillText(skillFile('code-review')!, 'Blocking'));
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
