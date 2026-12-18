// deliver: the batched read of waiting pull requests in `scripts/loop/github.mts` (#1835). Reads of `pull` within one
// window go out as one GraphQL query when there are two or more; the check reads of that turn take its answer. The
// recorded answers (`fixtures/batched-reads/recorded.json`) are GitHub's own, of GravionLabs/skills: the GraphQL query
// of two pull requests, their `gh pr view`, and per commit the GraphQL commit and its three REST lists.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATCH_KEEP_MS,
  BATCH_WINDOW_MS,
  type CheckState,
  type GhRun,
  addCount,
  createGitHub,
  ghBudget,
  graphChecks,
  noCounts,
  restCase,
  routeKey,
} from '../../../skills/delivery/deliver/scripts/loop/github.mts';

type Rest = { runs: unknown[]; checkRuns: unknown[]; statuses: unknown[] };
type Commit = Parameters<typeof graphChecks>[0];
const recorded = JSON.parse(
  readFileSync(path.resolve(__dirname, 'fixtures/batched-reads/recorded.json'), 'utf8'),
) as {
  batch: { data: { pulls: Record<string, { headRefOid: string }> } };
  view: Record<string, unknown>;
  commits: Record<string, { graphql: Commit; rest: Rest }>;
};
const REPO = 'GravionLabs/skills';
const head = (nr: number) => recorded.batch.data.pulls[`p${nr}`]!.headRefOid;
const byName = (checks: CheckState[] | undefined) =>
  [...(checks ?? [])].sort((a, b) => a.name.localeCompare(b.name) || a.url.localeCompare(b.url));

/**
 * A `gh` that answers from the recorded answers: the batched query, `gh pr view`, and the REST lists of a commit. `graphql`
 * replaces the answer of the batched query (a string or an error); every call is recorded with its token.
 */
function recordedGh(graphql?: () => string) {
  const calls: { args: string[]; token?: string }[] = [];
  const gh: GhRun = async (args, env) => {
    calls.push({ args, ...(env?.GH_TOKEN && { token: env.GH_TOKEN }) });
    const [command, route = '', nr = ''] = args;
    if (command === 'pr' && route === 'view') return JSON.stringify(recorded.view[nr]);
    if (route === 'graphql') return graphql ? graphql() : JSON.stringify(recorded.batch);
    const sha = /head_sha=(\w+)|commits\/(\w+)\//.exec(route)?.slice(1).find(Boolean) ?? '';
    const rest = recorded.commits[sha]!.rest;
    if (route.includes('/actions/runs')) return JSON.stringify({ workflow_runs: rest.runs });
    if (route.includes('/check-runs')) return JSON.stringify({ check_runs: rest.checkRuns });
    return JSON.stringify(rest.statuses);
  };
  return { gh, calls };
}

/** A clock whose window ends when the test says so; `now` moves by hand. */
function clock() {
  const ends: (() => void)[] = [];
  const state = { at: Date.parse('2026-12-18T08:00:00Z'), windows: [] as number[] };
  return {
    state,
    now: () => state.at,
    sleep: (ms: number) =>
      new Promise<void>((done) => {
        state.windows.push(ms);
        ends.push(done);
      }),
    endWindow: () => ends.shift()!(),
  };
}

/** The checks of `commit` the REST reads give, over the recorded REST lists. */
const restChecks = (commit: string) =>
  createGitHub({ repo: REPO, gh: recordedGh().gh }).checks(commit);

describe('createGitHub: the batched read of waiting pull requests (#1835)', () => {
  it('answers two reads of one window with one GraphQL query, counted with its points, and the check reads of that turn with none', async () => {
    const { gh, calls } = recordedGh();
    const time = clock();
    const counts = noCounts();
    const budget = ghBudget((kind, route, token, n) => addCount(counts, kind, route, token, n));
    const github = createGitHub({ repo: REPO, gh, budget, ...time });
    const reads = [github.pull(1836), github.pull(1830)];
    expect(calls).toEqual([]);
    time.endWindow();
    const [a, b] = await Promise.all(reads);
    expect(time.state.windows).toEqual([BATCH_WINDOW_MS]);
    expect(calls.map((c) => routeKey(c.args))).toEqual(['graphql:pulls']);
    expect(calls[0]!.args.at(-1)).toMatch(/p1836:pullRequest\(number:1836\).*p1830:pullRequest/);
    expect(counts.byRoute['graphql:pulls']).toEqual({
      calls: 1,
      notModified: 0,
      limitWaits: 0,
      points: 1,
    });
    expect([a!.head, b!.head]).toEqual([head(1836), head(1830)]);
    expect(await github.checkState(head(1836))).toBe('success');
    expect(byName(await github.checks(head(1836)))).toEqual(byName(await restChecks(head(1836))));
    expect(await github.checkState(head(1830))).toBe('failure');
    expect(calls).toHaveLength(1);
  });

  it('reads a pull request alone in its window with REST, as before, and a read after the window in the next one', async () => {
    const { gh, calls } = recordedGh();
    const time = clock();
    const github = createGitHub({ repo: REPO, gh, ...time });
    const first = github.pull(1836);
    time.endWindow();
    await first;
    const second = github.pull(1830);
    time.endWindow();
    await second;
    expect(time.state.windows).toEqual([BATCH_WINDOW_MS, BATCH_WINDOW_MS]);
    expect(calls.map((c) => c.args.slice(0, 3).join(' '))).toEqual([
      'pr view 1836',
      'pr view 1830',
    ]);
  });

  it.each([1836, 1830])(
    'gives pull request %i the state, head, mergeable and auto-merge its REST read gives',
    async (nr) => {
      const time = clock();
      const { gh, calls } = recordedGh();
      const batched = createGitHub({ repo: REPO, gh, ...time });
      const both = Promise.all([batched.pull(1836), batched.pull(1830)]);
      time.endWindow();
      const states = await both;
      expect(calls.map((c) => routeKey(c.args))).toEqual(['graphql:pulls']);
      const alone = createGitHub({ repo: REPO, gh: recordedGh().gh, sleep: async () => {} });
      expect(states[nr === 1836 ? 0 : 1]).toEqual(await alone.pull(nr));
    },
  );

  it.each(Object.keys(recorded.commits))(
    'maps the check suites, check runs and statuses of commit %s to the checks of its REST reads, a replaced workflow run too',
    async (commit) => {
      const mapped = graphChecks(
        JSON.parse(restCase(JSON.stringify(recorded.commits[commit]!.graphql))),
      );
      expect(byName(mapped)).toEqual(byName(await restChecks(commit)));
      expect(mapped!.length).toBeGreaterThan(0);
    },
  );

  it('maps running checks and statuses to pending, pass and fail, and a cut list to none', () => {
    const run = (id: number, status: string, conclusion: string | null) => ({
      id,
      name: `job ${id}`,
      status,
      conclusion,
      html_url: `https://github.com/o/r/actions/runs/9/job/${id}`,
    });
    const at = '2026-12-18T08:00:00Z';
    const commit: Commit = {
      oid: 'a',
      committedDate: at,
      statusCheckRollup: { state: 'PENDING' },
      status: {
        contexts: [
          { context: 'deploy', state: 'PENDING', target_url: null, updated_at: at },
          { context: 'scan', state: 'ERROR', target_url: 's', updated_at: at },
        ],
      },
      checkSuites: {
        totalCount: 1,
        nodes: [
          {
            status: 'IN_PROGRESS',
            app: { slug: 'github-actions' },
            workflowRun: { id: 9, workflow: { databaseId: 1 } },
            checkRuns: {
              totalCount: 3,
              nodes: [
                run(1, 'IN_PROGRESS', null),
                run(2, 'COMPLETED', 'NEUTRAL'),
                run(3, 'QUEUED', null),
              ],
            },
          },
        ],
      },
    };
    const lower = (c: Commit): Commit => JSON.parse(restCase(JSON.stringify(c)));
    expect(graphChecks(lower(commit))?.map((c) => `${c.name}:${c.state}:${c.job ?? ''}`)).toEqual([
      'job 1:pending:1',
      'job 2:pass:2',
      'job 3:pending:3',
      'deploy:pending:',
      'scan:fail:',
    ]);
    const cut = { ...commit, checkSuites: { ...commit.checkSuites, totalCount: 2 } };
    expect(graphChecks(lower(cut))).toBeUndefined();
  });

  it('reads the checks of a head with a red check with REST: the worker gets its job', async () => {
    const { gh, calls } = recordedGh();
    const time = clock();
    const github = createGitHub({ repo: REPO, gh, ...time });
    const both = Promise.all([github.pull(1836), github.pull(1830)]);
    time.endWindow();
    await both;
    const checks = await github.checks(head(1830));
    expect(byName(checks)).toEqual(byName(await restChecks(head(1830))));
    expect(checks.some((c) => c.state === 'fail' && c.job)).toBe(true);
    expect(calls.slice(1).map((c) => routeKey(c.args))).toEqual([
      'repos/{repo}/actions/runs',
      'repos/{repo}/commits/*/check-runs',
      'repos/{repo}/commits/*/statuses',
    ]);
  });

  it('keeps no answer past its turn: a check read later reads GitHub again', async () => {
    const { gh, calls } = recordedGh();
    const time = clock();
    const github = createGitHub({ repo: REPO, gh, ...time });
    const both = Promise.all([github.pull(1836), github.pull(1830)]);
    time.endWindow();
    await both;
    time.state.at += BATCH_KEEP_MS + 1;
    await github.checks(head(1836));
    expect(calls.map((c) => routeKey(c.args))).toEqual([
      'graphql:pulls',
      'repos/{repo}/actions/runs',
      'repos/{repo}/commits/*/check-runs',
      'repos/{repo}/commits/*/statuses',
    ]);
  });

  it.each([
    ['a rate limit', 'GraphQL: API rate limit already exceeded for user ID 1.'],
    ['HTTP 502', 'gh: HTTP 502: Bad Gateway'],
    ['a GraphQL error', 'GraphQL: Could not resolve to a PullRequest with the number of 1830.'],
  ])(
    'falls back to the REST reads of that round on %s, without a wait or a repeat',
    async (_name, stderr) => {
      const { gh, calls } = recordedGh(() => {
        throw Object.assign(new Error('gh failed'), { stderr });
      });
      const time = clock();
      const lines: string[] = [];
      const github = createGitHub({ repo: REPO, gh, log: (l) => lines.push(l), ...time });
      const both = Promise.all([github.pull(1836), github.pull(1830)]);
      time.endWindow();
      const states = await both;
      expect(states.map((s) => s.head)).toEqual([head(1836), head(1830)]);
      expect(calls.map((c) => c.args.slice(0, 3).join(' '))).toEqual([
        expect.stringMatching(/^api graphql -f$/),
        'pr view 1836',
        'pr view 1830',
      ]);
      expect(time.state.windows).toEqual([BATCH_WINDOW_MS]);
      expect(lines).toEqual([
        `gh: the query of 2 pull requests failed, REST reads them: ${stderr}`,
      ]);
    },
  );

  it('sends the query with the installation token of the GitHub App, as the reads it replaces', async () => {
    const { gh, calls } = recordedGh();
    const time = clock();
    const app = { token: async () => 'app-token', denied: new Set<string>() };
    const github = createGitHub({ repo: REPO, gh, app, ...time });
    const both = Promise.all([github.pull(1836), github.pull(1830)]);
    time.endWindow();
    await both;
    expect(calls.map((c) => [routeKey(c.args), c.token])).toEqual([['graphql:pulls', 'app-token']]);
  });
});
