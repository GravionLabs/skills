// deliver: the parts of the flow of one issue (#1770): the `gh` calls of `scripts/loop/github.mts` (repeat rules, the
// newest run per check) and the one worktree per issue of `scripts/loop/worktree.mts` against a real git repository.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type GhCounts,
  type GhRun,
  addCount,
  createGitHub,
  ghBudget,
  ghCaller,
  newestChecks,
  noCounts,
  routeKey,
} from '../../../skills/delivery/deliver/scripts/loop/github.mts';
import { createSelectGitHub } from '../../../skills/delivery/deliver/scripts/loop/select.mts';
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

/** The output of `gh api -i`: status line, headers, a blank line and the body. */
const included = (status: string, headers: Record<string, string>, body = '') =>
  [
    `HTTP/2.0 ${status}`,
    ...Object.entries(headers).map(([k, v]) => `${k}: ${v}\r`),
    '\r',
    body,
  ].join('\n');
/** A 304 as `gh` reports it: exit 1, `gh: HTTP 304` and the headers on stdout. */
const notModified = (headers: Record<string, string> = {}) =>
  Object.assign(new Error('gh failed'), {
    stderr: 'gh: HTTP 304\n',
    stdout: included('304 Not Modified', headers),
  });
const ifNoneMatch = (args: string[]) =>
  args.includes('-H') ? args[args.indexOf('-H') + 1] : undefined;

describe('ghCaller: conditional reads and the headroom (#1792)', () => {
  const counter = () => {
    const counts: GhCounts = noCounts();
    return {
      counts,
      budget: ghBudget((kind, route, token) => addCount(counts, kind, route, token)),
    };
  };

  it('sends the ETag of the last answer again and answers a 304 from the cache', async () => {
    const { counts, budget } = counter();
    const { gh, calls } = fakeGh([
      included('200 OK', { Etag: 'W/"e1"' }, '{"n":1}'),
      notModified(),
      included('200 OK', { Etag: 'W/"e2"' }, '{"n":2}'),
    ]);
    const call = ghCaller({ repo: 'o/r', gh, budget });
    expect(await call('api', 'repos/o/r/issues/12')).toBe('{"n":1}');
    expect(await call('api', 'repos/o/r/issues/12')).toBe('{"n":1}');
    expect(await call('api', 'repos/o/r/issues/12')).toBe('{"n":2}');
    expect(calls.map((c) => c.args)).toEqual([
      ['api', 'repos/o/r/issues/12', '-i'],
      ['api', 'repos/o/r/issues/12', '-i', '-H', 'If-None-Match: W/"e1"'],
      ['api', 'repos/o/r/issues/12', '-i', '-H', 'If-None-Match: W/"e1"'],
    ]);
    const tally = { calls: 3, notModified: 1, limitWaits: 0 };
    expect(counts).toEqual({
      ...tally,
      byRoute: { 'repos/{repo}/issues/N': tally },
      byToken: { login: tally },
    });
  });

  it('a write drops the entries of the issue and pull request it names and never caches', async () => {
    const answer = (n: number) => included('200 OK', { Etag: `"e${n}"` }, '{}');
    const { gh, calls } = fakeGh([answer(1), answer(2), answer(3), '', answer(4), notModified()]);
    const call = ghCaller({ repo: 'o/r', gh });
    await call('api', 'repos/o/r/pulls/12');
    await call('api', 'repos/o/r/issues/12/events?per_page=100', '--paginate', '--slurp');
    await call('api', 'repos/o/r/issues/13');
    await call('api', '-X', 'POST', 'repos/o/r/issues/12/labels', '-f', 'labels[]=x');
    await call('api', 'repos/o/r/pulls/12');
    await call('api', 'repos/o/r/issues/13');
    expect(calls.slice(4).map((c) => ifNoneMatch(c.args))).toEqual([
      undefined,
      'If-None-Match: "e3"',
    ]);
    expect(calls[3]!.args).not.toContain('-i');
  });

  it('a merge drops the cached reads of the issue its pull request closes too', async () => {
    const issue = (nr: number, etag: string) =>
      included(
        '200 OK',
        { Etag: `"${etag}"` },
        JSON.stringify({
          number: nr,
          title: 't',
          body: '',
          state: 'open',
          labels: [],
          created_at: '2026-01-01T00:00:00Z',
        }),
      );
    const pull = {
      number: 100,
      html_url: 'u',
      state: 'open',
      merged_at: null,
      closed_at: null,
      body: 'Closes #12',
      head: {
        ref: 'feat/12-x',
        sha: 'a'.repeat(40),
        repo: { full_name: 'o/r' },
      },
      base: { ref: 'main' },
    };
    const { gh, calls } = fakeGh([
      included('200 OK', { Etag: '"open"' }, JSON.stringify([pull])),
      issue(12, 'i12'),
      included('200 OK', { Etag: '"events"' }, '[]'),
      included('200 OK', { Etag: '"closed"' }, '[]'),
      issue(13, 'i13'),
      '',
      issue(12, 'i12b'),
      notModified(),
    ]);
    const github = createGitHub({ repo: 'o/r', gh });
    // the issue and its events are cached by `pulls`, the issue 13 by `issue`
    await github.pulls(12, 'main');
    await github.issue(13);
    expect((await github.merge(100, 'a'.repeat(40), 'squash')).ok).toBe(true);
    await github.issue(12);
    await github.issue(13);
    expect(calls.slice(6).map((c) => [c.args[1], ifNoneMatch(c.args)])).toEqual([
      ['repos/o/r/issues/12', undefined],
      ['repos/o/r/issues/13', 'If-None-Match: "i13"'],
    ]);
  });

  it('reads a list of one page conditionally and a longer one whole', async () => {
    const { gh, calls } = fakeGh([
      included('200 OK', { Etag: '"p"' }, '[1,2]'),
      included('200 OK', { Etag: '"q"', Link: '<u?page=2>; rel="next"' }, '[3]'),
      '[[3],[4]]',
    ]);
    const call = ghCaller({ repo: 'o/r', gh });
    expect(await call('api', 'repos/o/r/pulls?state=open', '--paginate', '--slurp')).toBe(
      '[[1,2]]',
    );
    expect(await call('api', 'repos/o/r/issues/1/comments', '--paginate', '--slurp')).toBe(
      '[[3],[4]]',
    );
    expect(calls[2]!.args).toEqual(['api', 'repos/o/r/issues/1/comments', '--paginate', '--slurp']);
  });

  it('waits for the reset below the headroom, says so in one line and counts the wait', async () => {
    const { counts, budget } = counter();
    const now = Date.parse('2026-12-16T08:00:00Z');
    const reset = now / 1000 + 120;
    const low = {
      'X-RateLimit-Resource': 'core',
      'X-RateLimit-Remaining': '999',
      'X-RateLimit-Reset': String(reset),
    };
    const { gh, calls } = fakeGh([
      included('200 OK', low, '{}'),
      included('200 OK', { ...low, 'X-RateLimit-Remaining': '4999' }, '{}'),
      '{}',
    ]);
    const lines: string[] = [];
    const waited: number[] = [];
    const call = ghCaller({
      repo: 'o/r',
      gh,
      budget,
      now: () => now,
      log: (line) => lines.push(line),
      sleep: async (ms) => {
        waited.push(ms);
      },
    });
    await call('api', 'repos/o/r/issues/1');
    await call('api', 'repos/o/r/issues/2');
    await call('api', 'repos/o/r/issues/3');
    expect(waited).toEqual([120_000]);
    expect(lines).toEqual([expect.stringMatching(/999 calls left .* waits until 08:02:00 UTC/)]);
    const tally = { calls: 3, notModified: 0, limitWaits: 1 };
    expect(counts).toEqual({
      ...tally,
      byRoute: { 'repos/{repo}/issues/N': tally },
      byToken: { login: tally },
    });
    expect(calls).toHaveLength(3);
  });

  it.each([
    ['search', []],
    ['graphql', []],
    [undefined, []],
    ['core', [120_000]],
  ])(
    'an answer of resource %s below the headroom makes the next read wait %j',
    async (name, waits) => {
      const now = Date.parse('2026-12-16T08:00:00Z');
      const low = {
        ...(name ? { 'X-RateLimit-Resource': name } : {}),
        'X-RateLimit-Remaining': '999',
        'X-RateLimit-Reset': String(now / 1000 + 120),
      };
      const { gh } = fakeGh([included('200 OK', low, '{}'), '{}']);
      const waited: number[] = [];
      const sleep = async (ms: number) => {
        waited.push(ms);
      };
      const call = ghCaller({ repo: 'o/r', gh, now: () => now, sleep });
      await call('api', 'repos/o/r/issues/1');
      await call('api', 'repos/o/r/issues/2');
      expect(waited).toEqual(waits);
    },
  );
});

describe('ghCaller: counts per route and the quota of a wait (#1800)', () => {
  const sha = '0123456789abcdef0123456789abcdef01234567';

  it.each([
    [['api', 'repos/o/secret-repo'], 'repos/{repo}'],
    [['api', 'repos/o/r/pulls/12/commits'], 'repos/{repo}/pulls/N/commits'],
    [['api', 'repos/o/r/issues/comments/99'], 'repos/{repo}/issues/comments/N'],
    [
      ['api', `repos/o/r/commits/${sha}/check-runs?filter=all`],
      'repos/{repo}/commits/*/check-runs',
    ],
    [['api', 'repos/o/r/commits/release/next'], 'repos/{repo}/commits/*'],
    [['api', 'repos/o/r/rules/branches/release/next'], 'repos/{repo}/rules/branches/*'],
    [['api', 'repos/o/r/compare/v1.2.3...abc?per_page=1'], 'repos/{repo}/compare/*'],
    [['api', 'repos/o/r/git/ref/tags/v1.2.3'], 'repos/{repo}/git/ref/tags/*'],
    [['api', 'repos/o/r/tags?per_page=100'], 'repos/{repo}/tags'],
    [
      ['api', 'repos/o/r/collaborators/octocat/permission'],
      'repos/{repo}/collaborators/*/permission',
    ],
    [
      ['api', '-X', 'DELETE', 'repos/o/r/issues/12/labels/agent%3Ax'],
      'repos/{repo}/issues/N/labels/*',
    ],
    [['api', 'repos/o/r/actions/runs?head_sha=abc'], 'repos/{repo}/actions/runs'],
    [['api', 'user', '--jq', '.login'], 'user'],
    [['api', 'graphql', '-f', 'query=query($n:Int!){repository(n:$n){id}}'], 'graphql:repository'],
    [['pr', 'view', '12', '--repo', 'o/r'], 'pr view'],
  ])('%j is counted as %s', (args, key) => {
    expect(routeKey(args)).toBe(key);
  });

  it.each([
    ['the header of the refusal', { 'X-RateLimit-Resource': 'graphql' }, '{}', 'graphql '],
    [
      'the exhausted quota of rate_limit without one',
      {},
      JSON.stringify({ resources: { core: { remaining: 0, reset: 0 } } }),
      'core ',
    ],
    ['nothing when neither says it', {}, '{}', ''],
  ])('the wait line names %s', async (_, headers, limits, named) => {
    const refused = Object.assign(new Error('gh failed'), {
      stderr: 'gh: API rate limit exceeded (HTTP 403)',
      stdout: included('403 Forbidden', headers),
    });
    const { gh } = fakeGh([refused, limits, '{}']);
    const lines: string[] = [];
    const counts = noCounts();
    const call = ghCaller({
      repo: 'o/r',
      gh,
      budget: ghBudget((kind, route, token) => addCount(counts, kind, route, token)),
      log: (line) => lines.push(line),
      sleep: async () => {},
    });
    await call('api', 'repos/o/r/issues/1');
    expect(lines).toEqual([expect.stringMatching(`^gh api: ${named}rate limit, waits \\d+ s$`)]);
    expect(counts.byRoute['repos/{repo}/issues/N']).toEqual({
      calls: 2,
      notModified: 0,
      limitWaits: 1,
    });
  });
});

describe('ghCaller: a write refused by a rate limit (#1832)', () => {
  const now = Date.parse('2026-12-18T08:00:00Z');
  const refused = () => failure('gh: API rate limit exceeded for user ID 1. (HTTP 403)');
  const spent = JSON.stringify({ resources: { core: { remaining: 0, reset: now / 1000 + 90 } } });
  const sha = 'a'.repeat(40);
  const waiting = (answers: (string | Error)[]) => {
    const { gh, calls } = fakeGh(answers);
    const waited: number[] = [];
    const counts = noCounts();
    const options = {
      repo: 'o/r',
      gh,
      now: () => now,
      budget: ghBudget((kind, route, token) => addCount(counts, kind, route, token)),
      sleep: async (ms: number) => {
        waited.push(ms);
      },
    };
    return { options, calls, waited, counts };
  };

  it.each<[string, (github: ReturnType<typeof createGitHub>) => Promise<unknown>]>([
    ['a label added', (g) => g.addLabel(1, 'x')],
    ['a label removed', (g) => g.removeLabel(1, 'x')],
    ['a comment', (g) => g.comment(1, 'text')],
    ['a close', (g) => g.closeIssue(1)],
    ['a merge', (g) => g.merge(4, sha, 'squash')],
    ['auto-merge on', (g) => g.enableAutoMerge(4, sha, 'squash')],
    ['auto-merge off', (g) => g.disableAutoMerge(4)],
  ])('%s waits until the reset and is sent again', async (_, write) => {
    const { options, calls, waited } = waiting([refused(), spent, '']);
    await write(createGitHub(options));
    expect(waited).toEqual([90_000]);
    expect(calls).toHaveLength(3);
    expect(calls[2]!.args).toEqual(calls[0]!.args);
  });

  it.each([
    'gh: Validation Failed (HTTP 422)',
    'gh: Bad Gateway (HTTP 502)',
    'error connecting to api.github.com',
  ])('calls a write that failed with %s once', async (stderr) => {
    const { options, calls, waited } = waiting([failure(stderr)]);
    await expect(createGitHub(options).comment(1, 'text')).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(waited).toEqual([]);
  });

  it('gives up after the waits a read gets in a row and counts them per route', async () => {
    const answers = [refused(), '{}', refused(), '{}', refused(), '{}', refused()];
    const { options, calls, waited, counts } = waiting(answers);
    await expect(createGitHub(options).addLabel(1, 'x')).rejects.toThrow();
    expect(waited).toEqual([60_000, 120_000, 300_000]);
    expect(calls.filter((c) => c.args.includes('POST'))).toHaveLength(4);
    expect(counts.byRoute['repos/{repo}/issues/N/labels']).toEqual({
      calls: 4,
      notModified: 0,
      limitWaits: 3,
    });
  });
});

describe('a missing issue, parent or label', () => {
  const gone = (status: string) => failure(`gh: Not Found (HTTP ${status})`);

  it('answers none for HTTP 404 (and 410 for an issue of the selection), and throws any other failure', async () => {
    const issues = createGitHub({ repo: 'o/r', gh: fakeGh([gone('404'), gone('404')]).gh });
    expect(await issues.parent(12)).toBeUndefined();
    await expect(issues.removeLabel(12, 'agent:handover')).resolves.toBeUndefined();
    const denied = createGitHub({ repo: 'o/r', gh: fakeGh([gone('403'), gone('403')]).gh });
    await expect(denied.parent(12)).rejects.toThrow('gh failed');
    await expect(denied.removeLabel(12, 'x')).rejects.toThrow('gh failed');
    const select = createSelectGitHub({ repo: 'o/r', gh: fakeGh([gone('410'), gone('403')]).gh });
    expect(await select.issue({ repo: 'o/r', number: 12 })).toBeUndefined();
    await expect(select.issue({ repo: 'o/r', number: 12 })).rejects.toThrow('gh failed');
  });
});

describe('createGitHub: the required checks of the base (#1805)', () => {
  it.each([
    [
      'the contexts of every ruleset',
      async () =>
        JSON.stringify([
          { type: 'deletion' },
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: [{ context: 'ci' }, { context: 'lint' }] },
          },
        ]),
      ['ci', 'lint'],
    ],
    [
      'none when they cannot be read',
      async (): Promise<string> => {
        throw Object.assign(new Error('gh'), { stderr: 'gh: Not Found (HTTP 404)' });
      },
      [],
    ],
  ])('answers %s, with one read per run', async (_name, answer, expected) => {
    const routes: string[] = [];
    const gh: GhRun = async (args) => {
      routes.push(args[1]!);
      return answer();
    };
    const github = createGitHub({ repo: 'o/r', gh });
    expect(await github.requiredChecks('release/next')).toEqual(expected);
    expect(await github.requiredChecks('release/next')).toEqual(expected);
    expect(routes).toEqual(['repos/o/r/rules/branches/release/next?per_page=100']);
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
    base: { ref: 'main' },
  });

  it('lists the open ones and those closed since the issue was last opened, not another issue or a fork', async () => {
    const fork = {
      ...pr(5, 'open', null),
      head: { ref: 'feat/12-x', sha: 'b', repo: { full_name: 'x/r' } },
    };
    const { gh } = fakeGh([
      // a list of one page is read without --paginate (`api <route> -i`)
      JSON.stringify([pr(9, 'open', null), pr(8, 'open', null, 'feat/120-y'), fork]),
      JSON.stringify({
        number: 12,
        title: 't',
        body: '',
        state: 'open',
        labels: [],
        created_at: '2026-12-01T00:00:00Z',
      }),
      JSON.stringify([{ event: 'reopened', created_at: '2026-12-10T00:00:00Z' }]),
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
    expect(await createGitHub({ repo: 'o/r', gh, sleep: async () => {} }).pull(9)).toEqual({
      state: 'open',
      head: 'b',
      mergeable: 'UNKNOWN',
      changedAt: Date.parse('2026-12-15T08:00:00Z'),
      autoMerge: false,
    });
  });
});

describe('createGitHub: auto-merge (#1834)', () => {
  const head = 'a'.repeat(40);
  const rollup = (state: string | null) =>
    JSON.stringify({
      data: { checkState: { object: { statusCheckRollup: state && { state } } } },
    });

  it.each([
    ['SUCCESS', 'success'],
    ['FAILURE', 'failure'],
    ['ERROR', 'failure'],
    ['PENDING', 'pending'],
    ['EXPECTED', 'pending'],
    [null, 'pending'],
  ])(
    'reads the combined state %s as %s with one GraphQL query of the commit',
    async (state, expected) => {
      const { gh, calls } = fakeGh([rollup(state)]);
      expect(await createGitHub({ repo: 'o/r', gh }).checkState(head)).toBe(expected);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.args.at(-1)).toMatch(`repository(owner:"o",name:"r"){object(oid:"${head}")`);
      expect(routeKey(calls[0]!.args)).toBe('graphql:checkState');
    },
  );

  it('repeats the GraphQL read of the state on HTTP 502, never a GraphQL mutation', async () => {
    const read = fakeGh([failure('HTTP 502: Bad Gateway'), rollup('SUCCESS')]);
    expect(
      await createGitHub({ repo: 'o/r', gh: read.gh, sleep: async () => {} }).checkState(head),
    ).toBe('success');
    expect(read.calls).toHaveLength(2);
    const write = fakeGh([failure('HTTP 502: Bad Gateway')]);
    const call = ghCaller({ repo: 'o/r', gh: write.gh, sleep: async () => {} });
    await expect(call('api', 'graphql', '-f', 'query=mutation{x}')).rejects.toThrow();
    expect(write.calls).toHaveLength(1);
  });

  it('enables auto-merge pinned to the commit, reports a refusal and disables it', async () => {
    const { gh, calls } = fakeGh([
      '',
      failure(
        'GraphQL: Auto merge is not allowed for this repository (enablePullRequestAutoMerge)',
      ),
      '',
    ]);
    const github = createGitHub({ repo: 'o/r', gh });
    expect(await github.enableAutoMerge(4, head, 'merge')).toEqual({ ok: true });
    expect(await github.enableAutoMerge(4, head, 'squash')).toEqual({
      ok: false,
      reason: 'GraphQL: Auto merge is not allowed for this repository (enablePullRequestAutoMerge)',
    });
    await github.disableAutoMerge(4);
    expect(calls.map((c) => c.args.join(' '))).toEqual([
      `pr merge 4 --repo o/r --auto --merge --match-head-commit ${head}`,
      `pr merge 4 --repo o/r --auto --squash --match-head-commit ${head}`,
      'pr merge 4 --repo o/r --disable-auto',
    ]);
  });

  it('reads whether auto-merge is on with the pull request', async () => {
    const { gh, calls } = fakeGh([
      JSON.stringify({
        state: 'OPEN',
        headRefOid: 'b',
        mergeable: 'MERGEABLE',
        commits: [{ oid: 'b', committedDate: '2026-12-15T08:00:00Z' }],
        autoMergeRequest: { enabledAt: '2026-12-15T08:01:00Z', mergeMethod: 'SQUASH' },
      }),
    ]);
    expect(await createGitHub({ repo: 'o/r', gh, sleep: async () => {} }).pull(9)).toMatchObject({
      autoMerge: true,
    });
    expect(calls[0]!.args.at(-1)).toContain('autoMergeRequest');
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

  /** A check run of job `id` in workflow run `of`. */
  const job = (of: number, id: number, name: string, conclusion: string) => ({
    ...run(id, name, 'completed', conclusion),
    html_url: `https://github.com/o/r/actions/runs/${of}/job/${id}`,
  });
  const workflow = (id: number, status = 'completed', workflow_id = 7) => ({
    id,
    workflow_id,
    status,
  });
  const replaced = [
    job(100, 1, 'Title', 'failure'),
    job(100, 2, 'PR checks passed', 'failure'),
    job(200, 3, 'Title', 'success'),
  ];
  const states = (...args: Parameters<typeof newestChecks>) =>
    newestChecks(...args).map((c) => `${c.name}:${c.state}`);

  it.each([
    ['is pending while the newer run is running', 'in_progress', ['PR checks passed:pending']],
    ['is dropped once the newer run is completed', 'completed', []],
  ])('a job only the replaced run has %s', (_name, status, missing) => {
    expect(states(replaced, [], [workflow(200, status), workflow(100)])).toEqual([
      'Title:pass',
      ...missing,
    ]);
  });

  it('keeps a failed job of the newest run of each workflow', () => {
    const runs = [job(100, 1, 'test', 'failure'), job(300, 4, 'lint', 'success')];
    const workflows = [workflow(100), workflow(300, 'completed', 8)];
    expect(states(runs, [], workflows)).toEqual(['test:fail', 'lint:pass']);
  });

  it('keeps a status and the check run of another app', () => {
    const other = { ...job(100, 1, 'snyk', 'failure'), app: { slug: 'snyk' } };
    const status = {
      context: 'deploy',
      state: 'failure',
      target_url: null,
      updated_at: '2026-12-15T08:00:00Z',
    };
    expect(states([other], [status], [workflow(100), workflow(200)])).toEqual([
      'snyk:fail',
      'deploy:fail',
    ]);
  });

  it('reads the workflow runs of the commit with one more call', async () => {
    const routes: string[] = [];
    const gh: GhRun = async (args) => {
      const route = args[1]!;
      routes.push(route);
      if (route.includes('/actions/runs'))
        return JSON.stringify({ workflow_runs: [workflow(100), workflow(200, 'queued')] });
      if (route.includes('/check-runs')) return JSON.stringify({ check_runs: replaced });
      return '[]';
    };
    const checks = await createGitHub({ repo: 'o/r', gh }).checks('abc');
    expect(checks.map((c) => c.state)).toEqual(['pass', 'pending']);
    expect(routes).toEqual([
      'repos/o/r/actions/runs?head_sha=abc&per_page=100',
      'repos/o/r/commits/abc/check-runs?filter=all&per_page=100',
      'repos/o/r/commits/abc/statuses?per_page=100',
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

  it('sameDiff and changes: a merge of the base changes no line of the approved diff, a change of one of its lines or its place does (#1804)', async () => {
    // nine lines, line 7 replaced by `seventh` when given
    const lines = (seventh?: string) =>
      Array.from({ length: 9 }, (_, i) => (i === 6 && seventh) || `line ${i + 1}`);
    const commit = (file: string, text: string[], message: string) => {
      writeFileSync(path.join(root, file), `${text.join('\n')}\n`);
      git(root, 'commit', '--quiet', '-am', message);
      return git(root, 'rev-parse', 'HEAD');
    };
    git(root, 'checkout', '--quiet', '-b', 'next', 'origin/main');
    writeFileSync(path.join(root, 'n.txt'), `${lines().join('\n')}\n`);
    git(root, 'add', 'n.txt');
    git(root, 'commit', '--quiet', '-m', 'base');
    git(root, 'push', '--quiet', 'origin', 'next');
    git(root, 'checkout', '--quiet', '-b', 'feat/14-x');
    const approved = commit('n.txt', lines('approved'), 'work');
    // the base moves on: new lines above the approved one shift its line numbers
    git(root, 'checkout', '--quiet', 'next');
    commit('n.txt', ['top 1', 'top 2', ...lines()], 'base moves');
    git(root, 'push', '--quiet', 'origin', 'next');
    git(root, 'checkout', '--quiet', 'feat/14-x');
    git(root, 'merge', '--quiet', '--no-edit', 'next');
    const merged = git(root, 'rev-parse', 'HEAD');
    const changed = commit('n.txt', ['top 1', 'top 2', ...lines('other')], 'fix');
    // the same added line at two places: equal without context, different with it
    const insert = (at: number) => {
      const text = ['top 1', 'top 2', ...lines()];
      text.splice(at, 0, 'added');
      return text;
    };
    git(root, 'checkout', '--quiet', '-b', 'feat/15-y', 'origin/next');
    const here = commit('n.txt', insert(3), 'here');
    git(root, 'checkout', '--quiet', '-B', 'feat/15-z', 'origin/next');
    const there = commit('n.txt', insert(9), 'there');
    git(root, 'checkout', '--quiet', 'main');

    const worktrees = issueWorktrees(root);
    expect(await worktrees.sameDiff(root, 'next', approved, merged)).toBe(true);
    expect(await worktrees.sameDiff(root, 'next', approved, changed)).toBe(false);
    expect(await worktrees.sameDiff(root, 'next', approved, 'f'.repeat(40))).toBe(false);
    expect(await worktrees.sameDiff(root, 'next', here, there)).toBe(false);
    const changes = await worktrees.changes(root, 'next', here);
    expect(changes?.files).toBe('M\tn.txt');
    expect(changes?.diff).toContain('+added');
    expect(await worktrees.changes(root, 'next', 'f'.repeat(40))).toBeUndefined();
  });
});
