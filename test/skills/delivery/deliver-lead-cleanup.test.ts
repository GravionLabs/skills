// deliver-lead: after a merge the tracker confirms, the worktrees and branches the run created go, and nothing else
// (#1259). Real git: a bare origin and a checkout of the lead, with worktrees as Claude Code makes them.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Leftovers,
  removeLeftovers,
} from '../../../skills/delivery/deliver-lead/scripts/cleanup.mts';
import {
  type Action,
  type StepResult,
  leafStep,
} from '../../../skills/delivery/deliver-lead/scripts/leaf.mts';
import { type TreeAction, treeStep } from '../../../skills/delivery/deliver-lead/scripts/tree.mts';
import { uuid7 } from '../../../skills/delivery/deliver/scripts/events.mts';
import type { Pull, Tracker } from '../../../skills/delivery/deliver/scripts/tracker.mts';
import { type HostScenario, runLead } from './deliver-lead/fake-host.mts';
import { type FakeIssue, create } from './deliver/tracker/fake.mts';

let dir: string;
let origin: string;
let repo: string;

const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const commit = (at: string, message: string) => {
  git(at, 'commit', '-q', '--allow-empty', '-m', message);
  return git(at, 'rev-parse', 'HEAD');
};
const branches = (at: string) =>
  git(at, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort();
const tree = (handle: string) => path.join(repo, '.claude/worktrees', `agent-${handle}`);
/** A worktree as the harness makes it for an agent: on `worktree-agent-<handle>`, from the default branch. */
const agent = (handle: string) => {
  const at = tree(handle);
  git(repo, 'worktree', 'add', '-q', '-b', `worktree-agent-${handle}`, at, 'origin/main');
  return at;
};
/** An implementer: it creates `branch` from the base in its worktree, commits and pushes it. */
const implement = (handle: string, branch: string) => {
  const at = agent(handle);
  git(at, 'checkout', '-q', '--no-track', '-b', branch, 'origin/release/next');
  const head = commit(at, `work of ${branch}`);
  git(at, 'push', '-q', 'origin', branch);
  return head;
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'deliver-lead-cleanup-'));
  origin = path.join(dir, 'origin.git');
  const seed = path.join(dir, 'seed');
  repo = path.join(dir, 'repo');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', seed]);
  commit(seed, 'first');
  git(seed, 'push', '-q', origin, 'main', 'main:release/next');
  execFileSync('git', ['clone', '-q', '--branch', 'release/next', origin, repo], {
    stdio: 'ignore',
  });
  writeFileSync(path.join(repo, '.git/info/exclude'), '.claude/\n');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const drop = (pull: Pull) => {
  git(repo, 'push', '-q', 'origin', '--delete', pull.branch);
};
const pullOn = (branch: string): Pull => ({ id: 1, title: '', url: 'u', branch });

describe('removeLeftovers', () => {
  const merged = (head: string, extra: Partial<Leftovers> = {}): Leftovers => ({
    cwd: repo,
    handles: ['a1'],
    branches: ['feat/1-x'],
    merged: [head, 'refs/remotes/origin/release/next', 'refs/remotes/origin/main'],
    keep: ['release/next', 'main'],
    remote: { pull: pullOn('feat/1-x'), head, drop },
    ...extra,
  });

  it('removes worktrees, both local branches and the remote branch; a repeated call does nothing', () => {
    const first = implement('a1', 'feat/1-x');
    // a fix round pushed from a detached head: the first worktree is behind, a reviewer is detached
    const fix = agent('a2');
    git(fix, 'checkout', '-q', '--detach', first);
    const head = commit(fix, 'fix');
    git(fix, 'push', '-q', 'origin', 'HEAD:feat/1-x');
    git(agent('r1'), 'checkout', '-q', '--detach', first);
    // an ignored file is no uncommitted change
    writeFileSync(path.join(repo, '.git/info/exclude'), '.claude/\nnode_modules/\n');
    mkdirSync(path.join(tree('a2'), 'node_modules'));
    writeFileSync(path.join(tree('a2'), 'node_modules/x'), 'x');
    // `gone` has no worktree and no branch: the harness removed it
    const input = merged(head, { handles: ['a1', 'a2', 'r1', 'gone'] });

    expect(removeLeftovers(input)).toEqual([]);
    expect(['a1', 'a2', 'r1'].filter((h) => existsSync(tree(h)))).toEqual([]);
    expect(branches(repo)).toEqual(['release/next']);
    expect(branches(origin)).toEqual(['main', 'release/next']);
    expect(removeLeftovers(input)).toEqual([]);
  });

  it.each([
    ['an untracked file', (at: string) => writeFileSync(path.join(at, 'note'), 'x')],
    [
      'a staged file',
      (at: string) => {
        writeFileSync(path.join(at, 'note'), 'x');
        git(at, 'add', 'note');
      },
    ],
  ])('keeps a worktree with %s, whatever the status settings hide', (_, dirty) => {
    const head = implement('a1', 'feat/1-x');
    git(repo, 'config', 'status.showUntrackedFiles', 'no');
    dirty(tree('a1'));

    expect(removeLeftovers(merged(head))).toEqual([
      'worktree .claude/worktrees/agent-a1 (uncommitted changes)',
      'branch feat/1-x (checked out in .claude/worktrees/agent-a1)',
    ]);
    expect(existsSync(path.join(tree('a1'), 'note'))).toBe(true);
    // the harness branch is merged and checked out nowhere: it goes although its worktree stays
    expect(branches(repo)).toEqual(['feat/1-x', 'release/next']);
  });

  it('never unlocks: a locked worktree and one of a worker not known to have ended stay', () => {
    const head = implement('a1', 'feat/1-x');
    git(repo, 'worktree', 'lock', '--reason', 'claude agent agent-a1 (pid 1)', tree('a1'));
    agent('a2');

    expect(
      removeLeftovers(merged(head, { handles: ['a1'], unfinished: ['a2'], branches: [] })),
    ).toEqual([
      'worktree .claude/worktrees/agent-a1 (locked: claude agent agent-a1 (pid 1))',
      'worktree .claude/worktrees/agent-a2 (its worker is not known to have ended)',
    ]);
    expect([existsSync(tree('a1')), existsSync(tree('a2'))]).toEqual([true, true]);
    expect(branches(repo)).toEqual(['feat/1-x', 'release/next', 'worktree-agent-a2']);
  });

  it('names the harness branch of a kept worktree when it is held or not merged', () => {
    const head = implement('a1', 'feat/1-x');
    // a1 is still on its harness branch, a2 left a commit on its own and went on detached
    agent('held');
    git(repo, 'worktree', 'lock', tree('held'));
    const at = agent('a2');
    commit(at, 'not merged');
    git(at, 'checkout', '-q', '--detach', head);
    git(repo, 'worktree', 'lock', at);

    expect(removeLeftovers(merged(head, { handles: ['held', 'a2'], branches: [] }))).toEqual([
      'worktree .claude/worktrees/agent-held (locked)',
      'worktree .claude/worktrees/agent-a2 (locked)',
      'branch worktree-agent-held (checked out in .claude/worktrees/agent-held)',
      'branch worktree-agent-a2 (holds commits the merge does not contain)',
    ]);
    expect(branches(repo)).toEqual(
      expect.arrayContaining(['worktree-agent-a2', 'worktree-agent-held']),
    );
  });

  it('keeps commits the merge does not contain: worktree, local and remote branch', () => {
    const head = implement('a1', 'feat/1-x');
    commit(tree('a1'), 'not merged');
    git(tree('a1'), 'push', '-q', 'origin', 'feat/1-x');
    const detached = agent('a2');
    git(detached, 'checkout', '-q', '--detach', head);
    commit(detached, 'never pushed');

    expect(removeLeftovers(merged(head, { handles: ['a1', 'a2'] }))).toEqual([
      'worktree .claude/worktrees/agent-a1 (holds commits the merge does not contain)',
      'worktree .claude/worktrees/agent-a2 (holds commits the merge does not contain)',
      'branch feat/1-x (checked out in .claude/worktrees/agent-a1)',
      'remote branch feat/1-x (holds commits the merge does not contain)',
    ]);
    git(repo, 'worktree', 'remove', tree('a1'));
    expect(removeLeftovers(merged(head, { handles: [] }))[0]).toBe(
      'branch feat/1-x (holds commits the merge does not contain)',
    );
    expect(branches(origin)).toContain('feat/1-x');
  });

  it('leaves the own checkout, other worktrees and branches, and the base and default branch', () => {
    const head = implement('a1', 'feat/1-x');
    // a worktree and a branch of another run, and a worktree of the owner on the same naming
    implement('other', 'feat/2-y');
    const input = merged(head, {
      cwd: tree('a1'),
      handles: ['a1', '../a1', 'nobody'],
      branches: ['release/next', 'main'],
      remote: { pull: pullOn('release/next'), head, drop },
    });
    git(repo, 'checkout', '-q', '--detach');
    git(repo, 'branch', '-q', 'main', 'origin/main');

    expect(removeLeftovers(input)).toEqual([]);
    expect([existsSync(tree('a1')), existsSync(tree('other'))]).toEqual([true, true]);
    expect(branches(repo)).toEqual(expect.arrayContaining(['main', 'release/next', 'feat/2-y']));
    expect(branches(origin)).toEqual(['feat/1-x', 'feat/2-y', 'main', 'release/next']);
  });

  it('names a failed removal and goes on', () => {
    const head = implement('a1', 'feat/1-x');
    const failing = () => {
      throw new Error('HTTP 403\nmore');
    };
    const remote = { pull: pullOn('feat/1-x'), head, drop: failing };

    expect(removeLeftovers(merged(head, { remote }))).toEqual([
      'remote branch feat/1-x (HTTP 403)',
    ]);
    expect(removeLeftovers(merged(head, { remote: { ...remote, drop: () => {} } }))).toEqual([
      'remote branch feat/1-x (still there)',
    ]);
    expect(existsSync(tree('a1'))).toBe(false);
    expect(removeLeftovers(merged(head, { cwd: path.join(dir, 'nowhere') }))[0]).toMatch(
      /^nothing removed: /,
    );
  });
});

const BRANCH = 'feat/12-leaf-step';

/**
 * The leaf flow over the fake tracker, with real commits: every worker works in a worktree named after its handle, the
 * gates guard and merge-approved are stubbed (their CLIs load a tracker of their own).
 */
async function leaf({
  host = {},
  guard = 'pass',
  existing = false,
}: {
  host?: HostScenario;
  guard?: 'pass' | 'owner';
  existing?: boolean;
}) {
  const fakeDir = path.join(dir, 'fake');
  mkdirSync(fakeDir);
  vi.stubEnv('FAKE_DIR', fakeDir);
  writeFileSync(
    path.join(fakeDir, 'scenario.json'),
    JSON.stringify({
      items: [],
      repositories: {
        'fake/repo': {
          issues: [{ number: 12, title: '[PBI] feat: leaf step', labels: ['pbi'], body: '' }],
        },
      },
    }),
  );
  if (existing) git(repo, 'branch', '-q', '--no-track', BRANCH, 'origin/release/next');
  const fake = create({ cwd: repo, base: 'release/next', selection: {}, trustAuthors: false });
  let merged = false;
  const remoteHead = () => git(origin, 'rev-parse', BRANCH);
  const real = (pull: Pull | undefined) => pull && { ...pull, branch: BRANCH };
  const tracker: Tracker = {
    ...fake,
    pullOf: (item) => (merged ? undefined : real(fake.pullOf(item))),
    mergedPullOf: () =>
      merged
        ? { id: 112, title: '', url: 'https://example.test/pull/112', branch: BRANCH }
        : undefined,
    compareRefs: (_, head) => ({ base: 'base-sha', head: head ?? remoteHead() }),
    dropBranch: drop,
  };
  const events = path.join(dir, 'events');
  const run = uuid7();
  const step = (result: StepResult | undefined, resume = false) =>
    leafStep({
      tracker,
      events,
      issue: 12,
      run,
      result,
      resume,
      cwd: repo,
      layers: [],
      cleanup: true,
      gates: {
        guard: async () => ({ result: guard, reason: 'protected', evidence: {} }),
        mergeApproved: async (args) => {
          merged = true;
          return { result: 'pass', reason: 'merged', evidence: { sha: args[1] } };
        },
      },
    });
  const briefs: string[] = [];
  const work = async (result: StepResult | undefined) => {
    // the host starts the worker: its worktree exists when the step learns the handle
    const handle = result?.state === undefined ? result?.handle : undefined;
    if (handle && !result?.report && !result?.answer && !existsSync(tree(handle))) {
      const last = briefs.at(-1)!;
      if (handle.endsWith('reviewer'))
        git(agent(handle), 'checkout', '-q', '--detach', remoteHead());
      else if (!last.includes('--review-file')) implement(handle, BRANCH);
      else {
        const at = agent(handle);
        git(at, 'checkout', '-q', '--detach', `origin/${BRANCH}`);
        commit(at, 'fix');
        git(at, 'push', '-q', 'origin', `HEAD:${BRANCH}`);
      }
    }
    const action: Action = await step(result);
    if (action.do === 'start-worker') briefs.push(action.brief);
    return action;
  };
  const out = await runLead(work, { fakeDir, issue: 12, scenario: host });
  return { ...out, briefs, step };
}

describe('leafStep after a merge', () => {
  it('removes everything the run created, after a fix round beside the first worktree', async () => {
    const out = await leaf({ host: { reviewer: [{ verdict: 'changes' }, {}] } });

    expect(out.report).toMatchObject({
      outcome: 'merged',
      reason: 'merged by the step script (gate merge-approved: pass)',
    });
    expect(branches(repo)).toEqual(['release/next']);
    expect(branches(origin)).toEqual(['main', 'release/next']);
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1);
    const [implementer, , fix] = out.briefs;
    expect(fix).toContain(`\`git checkout --detach FETCH_HEAD\``);
    expect(fix).toContain(`\`git push origin HEAD:${BRANCH}\``);
    expect(implementer).not.toContain('--detach');
    // repeated and resumed calls give the same report
    expect(await out.step(undefined)).toEqual({ do: 'end', report: out.report });
    expect(await out.step(undefined, true)).toEqual({ do: 'end', report: out.report });
  });

  it('keeps a branch that existed before the run, local and remote', async () => {
    // the implementer of this scenario reuses the branch
    git(repo, 'push', '-q', 'origin', `origin/release/next:refs/heads/${BRANCH}`);
    git(repo, 'branch', '-q', '--no-track', BRANCH, 'origin/release/next');
    const first = agent('w1-implementer');
    git(first, 'checkout', '-q', BRANCH);
    commit(first, 'work');
    git(first, 'push', '-q', 'origin', BRANCH);
    const out = await leaf({});

    expect(out.report.outcome).toBe('merged');
    expect(existsSync(first)).toBe(false);
    expect(branches(repo)).toEqual([BRANCH, 'release/next']);
    expect(branches(origin)).toContain(BRANCH);
  });

  it('removes nothing of a handed-over issue', async () => {
    const out = await leaf({ guard: 'owner' });

    expect(out.report.outcome).toBe('ended');
    expect(existsSync(tree('w1-implementer'))).toBe(true);
    expect(branches(repo)).toEqual([BRANCH, 'release/next', 'worktree-agent-w1-implementer']);
    expect(branches(origin)).toContain(BRANCH);
  });
});

describe('treeStep at the end', () => {
  it('removes the finished leaf leads and names the locked one', async () => {
    const fakeDir = path.join(dir, 'fake');
    mkdirSync(fakeDir);
    vi.stubEnv('FAKE_DIR', fakeDir);
    const file = path.join(fakeDir, 'scenario.json');
    const work = (number: number): FakeIssue => ({
      number,
      title: `[PBI] ${number}`,
      labels: ['pbi'],
      state: 'open',
    });
    const issues: FakeIssue[] = [
      { number: 4, title: '[Feature] 4', labels: ['feature'], subIssues: [12, 13] },
      work(12),
      work(13),
    ];
    const scenario = {
      items: [],
      mergedBefore: [] as number[],
      repositories: { 'fake/repo': { issues } },
    };
    writeFileSync(file, JSON.stringify(scenario));
    const run = uuid7();
    const step = (result?: StepResult) =>
      treeStep({
        tracker: create({ cwd: repo, base: 'release/next', selection: {}, trustAuthors: false }),
        events: path.join(dir, 'events'),
        ref: '4',
        run,
        result,
        cwd: repo,
        layers: [],
        cleanup: true,
      });

    let action: TreeAction = await step();
    const leads: string[] = [];
    for (let n = 1; action.do !== 'end' && n < 20; n++) {
      if (action.do !== 'start-worker') throw new Error(`unexpected ${action.do}`);
      const { branch, name } = action;
      const handle = `l${leads.push(branch)}`;
      git(agent(handle), 'checkout', '-q', '--no-track', '-b', branch, 'origin/release/next');
      if (handle === 'l2') git(repo, 'worktree', 'lock', '--reason', 'held', tree(handle));
      await step({ handle, name });
      // the leaf lead merges its leaf, and the issue closes
      const issue = Number(/issue-(\d+)/.exec(name)![1]);
      scenario.mergedBefore.push(issue);
      issues.find((i) => i.number === issue)!.state = 'closed';
      writeFileSync(file, JSON.stringify(scenario));
      action = await step({ handle, report: 'done' });
    }

    expect(action.do === 'end' && action.report.leftover).toEqual([
      'worktree .claude/worktrees/agent-l2 (locked: held)',
      `branch ${leads[1]} (checked out in .claude/worktrees/agent-l2)`,
    ]);
    expect([existsSync(tree('l1')), existsSync(tree('l2'))]).toEqual([false, true]);
    expect(branches(repo)).toEqual([leads[1], 'release/next']);
    expect(await step()).toEqual(action);
  });
});
