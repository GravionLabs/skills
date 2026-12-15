// deliver: the parts of the flow of one issue (#1770): the `gh` calls of `scripts/loop/github.mts` (repeat rules, the
// newest run per check) and the one worktree per issue of `scripts/loop/worktree.mts` against a real git repository.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type GhRun,
  createGitHub,
  ghCaller,
  newestChecks,
} from '../../../skills/delivery/deliver/scripts/loop/github.mts';
import { issueWorktrees } from '../../../skills/delivery/deliver/scripts/loop/worktree.mts';

const failure = (stderr: string) => Object.assign(new Error('gh failed'), { stderr });

/** A `gh` that answers from a queue per call and records the arguments and the token. */
function fakeGh(answers: (string | Error)[]) {
  const calls: { args: string[]; token?: string }[] = [];
  const gh: GhRun = async (args, env) => {
    calls.push({ args, ...(env?.GH_TOKEN && { token: env.GH_TOKEN }) });
    const answer = answers.shift() ?? '{}';
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { gh, calls };
}

describe('ghCaller', () => {
  const sleeps: number[] = [];
  const sleep = async (ms: number) => {
    sleeps.push(ms);
  };

  it('repeats a read on HTTP 502 and never repeats a write', async () => {
    const read = fakeGh([failure('HTTP 502: Bad Gateway'), '{"ok":1}']);
    const call = ghCaller({ repo: 'o/r', gh: read.gh, sleep });
    expect(await call('api', 'repos/o/r/pulls/1')).toBe('{"ok":1}');
    expect(read.calls).toHaveLength(2);

    const write = fakeGh([failure('HTTP 502: Bad Gateway')]);
    const writer = ghCaller({ repo: 'o/r', gh: write.gh, sleep });
    await expect(writer('api', '-X', 'PUT', 'repos/o/r/pulls/1/merge')).rejects.toThrow();
    expect(write.calls).toHaveLength(1);
  });

  it('waits on a rate limit and gives up on a 404 at once', async () => {
    const limited = fakeGh([failure('API rate limit exceeded'), failure('x'), 'done']);
    const call = ghCaller({ repo: 'o/r', gh: limited.gh, sleep });
    expect(await call('api', 'repos/o/r/issues/1')).toBe('done');
    expect(limited.calls[1]!.args).toEqual(['api', 'rate_limit']);

    const missing = fakeGh([failure('HTTP 404: Not Found')]);
    await expect(
      ghCaller({ repo: 'o/r', gh: missing.gh, sleep })('api', 'repos/o/r/issues/1'),
    ).rejects.toThrow();
    expect(missing.calls).toHaveLength(1);
  });

  it('reads the repository with the app token and writes with the login', async () => {
    const { gh, calls } = fakeGh(['{}', '{}']);
    const call = ghCaller({ repo: 'o/r', gh, sleep, readToken: () => 'app' });
    await call('api', 'repos/o/r/issues/1');
    await call('api', '-X', 'POST', 'repos/o/r/issues/1/comments', '-f', 'body=x');
    expect(calls.map((c) => c.token)).toEqual(['app', undefined]);
  });

  it('merges with the commit of the approval and reports a refusal', async () => {
    const { gh, calls } = fakeGh([failure('HTTP 405: Required status check "ci" is expected')]);
    const github = createGitHub({ repo: 'o/r', gh, sleep });
    const answer = await github.merge(4, 'a'.repeat(40), 'squash');
    expect(answer).toEqual({
      ok: false,
      reason: 'HTTP 405: Required status check "ci" is expected',
    });
    expect(calls[0]!.args).toContain(`sha=${'a'.repeat(40)}`);
  });
});

describe('createGitHub: the pull requests of the issue', () => {
  const pr = (number: number, state: string, closedAt: string | null, ref = `feat/12-x`) => ({
    number,
    html_url: `u/${number}`,
    state,
    merged_at: null,
    closed_at: closedAt,
    body: 'Closes #12',
    head: { ref, sha: 'a'.repeat(40), repo: { full_name: 'o/r' } },
  });

  it('lists the open ones and those closed since the issue was last opened, not another issue or a fork', async () => {
    const fork = {
      ...pr(5, 'open', null),
      head: { ref: 'feat/12-x', sha: 'b', repo: { full_name: 'x/r' } },
    };
    const { gh } = fakeGh([
      JSON.stringify([[pr(9, 'open', null), pr(8, 'open', null, 'feat/120-y'), fork]]),
      JSON.stringify({
        number: 12,
        title: 't',
        body: '',
        state: 'open',
        labels: [],
        created_at: '2026-12-01T00:00:00Z',
      }),
      JSON.stringify([[{ event: 'reopened', created_at: '2026-12-10T00:00:00Z' }]]),
      JSON.stringify([
        pr(7, 'closed', '2026-12-11T00:00:00Z'),
        pr(6, 'closed', '2026-12-05T00:00:00Z'),
      ]),
    ]);
    const pulls = await createGitHub({ repo: 'o/r', gh }).pulls(12, 'main');
    expect(pulls.map((p) => `${p.number}:${p.state}`)).toEqual(['7:closed', '9:open']);
  });

  it('reads the last change of a pull request from its head commit', async () => {
    const { gh } = fakeGh([
      JSON.stringify({
        state: 'OPEN',
        headRefOid: 'b',
        mergeable: 'UNKNOWN',
        commits: [
          { oid: 'a', committedDate: '2026-12-15T07:00:00Z' },
          { oid: 'b', committedDate: '2026-12-15T08:00:00Z' },
        ],
      }),
    ]);
    expect(await createGitHub({ repo: 'o/r', gh }).pull(9)).toEqual({
      state: 'open',
      head: 'b',
      mergeable: 'UNKNOWN',
      changedAt: Date.parse('2026-12-15T08:00:00Z'),
    });
  });
});

describe('newestChecks', () => {
  const run = (id: number, name: string, status: string, conclusion: string | null) => ({
    id,
    name,
    status,
    conclusion,
    html_url: `u/${id}`,
    app: { slug: 'github-actions' },
  });

  it('takes the newest run per name: a cancelled run a newer one replaced does not count', () => {
    const checks = newestChecks(
      [
        run(1, 'test', 'completed', 'cancelled'),
        run(2, 'test', 'completed', 'success'),
        run(3, 'lint', 'completed', 'skipped'),
      ],
      [],
    );
    expect(checks).toEqual([
      { name: 'test', state: 'pass', url: 'u/2', job: 2 },
      { name: 'lint', state: 'pass', url: 'u/3', job: 3 },
    ]);
  });

  it('reads a newest cancelled or running run, and the newest commit status per context', () => {
    const checks = newestChecks(
      [
        run(5, 'test', 'completed', 'success'),
        run(6, 'test', 'completed', 'cancelled'),
        run(7, 'e2e', 'in_progress', null),
      ],
      [
        {
          context: 'deploy',
          state: 'failure',
          target_url: null,
          updated_at: '2026-12-15T08:00:00Z',
        },
        {
          context: 'deploy',
          state: 'success',
          target_url: 's',
          updated_at: '2026-12-15T09:00:00Z',
        },
      ],
    );
    expect(checks.map((c) => `${c.name}:${c.state}`)).toEqual([
      'test:fail',
      'e2e:pending',
      'deploy:pass',
    ]);
  });
});

describe('issueWorktrees', () => {
  let base: string;
  let root: string;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

  beforeAll(() => {
    base = realpathSync(mkdtempSync(path.join(tmpdir(), 'issue-wt-')));
    const origin = path.join(base, 'origin.git');
    git(base, 'init', '--quiet', '--bare', '-b', 'main', origin);
    root = path.join(base, 'repo');
    git(base, 'clone', '--quiet', origin, root);
    git(root, 'config', 'user.email', 't@example.com');
    git(root, 'config', 'user.name', 't');
    writeFileSync(path.join(root, 'a.txt'), 'a\n');
    git(root, 'add', 'a.txt');
    git(root, 'commit', '--quiet', '-m', 'init');
    git(root, 'push', '--quiet', 'origin', 'HEAD:main');
    git(root, 'checkout', '--quiet', '-b', 'feat/12-x');
    git(root, 'commit', '--quiet', '--allow-empty', '-m', 'work');
    git(root, 'push', '--quiet', 'origin', 'feat/12-x');
    git(root, 'checkout', '--quiet', 'main');
    git(root, 'branch', '--quiet', '-D', 'feat/12-x');
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('places the worktree at the base, then on the branch of the pull request at its head, and removes it', async () => {
    const worktrees = issueWorktrees(root);
    const atBase = await worktrees.place(12, 'main');
    expect(atBase).toEqual({ dir: path.join(root, '.worktrees', 'wt-12') });
    const dir = (atBase as { dir: string }).dir;
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(git(root, 'rev-parse', 'origin/main'));

    const head = git(root, 'rev-parse', 'origin/feat/12-x');
    expect(await worktrees.place(12, 'feat/12-x', head)).toEqual({ dir });
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('feat/12-x');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(head);

    expect(await worktrees.remove(12)).toBeUndefined();
    expect(existsSync(dir)).toBe(false);
  });

  it('never throws away a changed tracked file or an unpushed commit: it names the worktree', async () => {
    const worktrees = issueWorktrees(root);
    const { dir } = (await worktrees.place(13, 'main')) as { dir: string };
    writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
    const changed = await worktrees.place(13, 'main');
    expect(changed).toEqual({
      needsYou: expect.stringMatching(/wt-13 holds changed tracked files/),
    });

    git(dir, 'commit', '--quiet', '-am', 'local');
    expect(await worktrees.place(13, 'main')).toEqual({
      needsYou: expect.stringMatching(/wt-13 holds 1 unpushed commit/),
    });
    expect(await worktrees.remove(13)).toMatch(/unpushed/);
    expect(existsSync(dir)).toBe(true);
  });
});
