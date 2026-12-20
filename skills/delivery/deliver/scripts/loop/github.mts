// The GitHub calls of the flow of one issue (`issue.mts`, #1770), and nothing else. Every `gh` call has a timeout. A
// read is repeated on HTTP 5xx or a network error; a write only after a rate-limit refusal; both wait for it. Plain `api`
// reads are conditional (ETag) and keep a headroom of the quota (#1792).
import { execFile } from 'node:child_process';
import type { AppReads } from './app-token.mts';

/** The body of a pull request closes issue `id` with a closing keyword (`Closes #12`, `fixes #12`, `Resolved #12`). */
export function closesIssue(body: string | null | undefined, id: number): boolean {
  const keyword = `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s*:?\\s+#${id}(?!\\d)`;
  return new RegExp(keyword, 'i').test(body ?? '');
}

/** The default branch takes merge commits (its ruleset allows only those, and the Conventional Commits stay visible); every other base takes squash. */
export function mergeMethodFor(base: string, defaultBranch: string): 'merge' | 'squash' {
  return base === defaultBranch ? 'merge' : 'squash';
}

export const MERGE_COMMITS_QUERY =
  'query($owner:String!,$name:String!,$number:Int!,$search:String!){repository(owner:$owner,name:$name){issue(number:$number){closedByPullRequestsReferences(includeClosedPrs:true,first:50){nodes{merged mergeCommit{oid} repository{nameWithOwner}}}}}search(query:$search,type:ISSUE,first:100){nodes{... on PullRequest{title mergeCommit{oid}}}}}';

const repository = (repo: string) => `repository(owner:"${repo.replace('/', '",name:"')}")`;
/** The `query=` field of the combined check state of a commit; the alias names its route key (`graphql:checkState`). */
export const checkStateQuery = (repo: string, commit: string) =>
  `query={checkState:${repository(repo)}{object(oid:"${commit}"){... on Commit{statusCheckRollup{state}}}} rateLimit{cost}}`;

/** Reads of `pull` this close together are answered together, two or more by one GraphQL query (#1835)... */
export const BATCH_WINDOW_MS = 2000;
/** ...whose checks of a head serve the check reads of the same turn this long. */
export const BATCH_KEEP_MS = 10_000;
// a pull request, and the check suites, check runs and statuses of its head named as their REST reads name them
const PULL =
  'state headRefOid mergeable autoMergeRequest{enabledAt} commits(last:1){nodes{commit{oid committedDate statusCheckRollup{state} status{contexts{context state target_url:targetUrl updated_at:createdAt}} checkSuites(first:20){totalCount nodes{status app{slug} workflowRun{id:databaseId workflow{databaseId}} checkRuns(first:100,filterBy:{checkType:ALL}){totalCount nodes{id:databaseId name status conclusion html_url:permalink}}}}}}}';
/** The `query=` field of the batched read of pull requests (`graphql:pulls`), with its cost. */
export const pullsQuery = (repo: string, numbers: number[]) =>
  `query={pulls:${repository(repo)}{${numbers.map((n) => `p${n}:pullRequest(number:${n}){${PULL}}`).join(' ')}} rateLimit{cost}}`;

type MergedNode = {
  merged?: boolean;
  title?: string;
  mergeCommit?: { oid: string } | null;
  repository?: { nameWithOwner: string };
};

/** The merge commits of the answer of `MERGE_COMMITS_QUERY`: closing pull requests of the repository, then named ones. */
export function mergeCommitsOf(
  answer: {
    data: {
      repository: { issue: { closedByPullRequestsReferences: { nodes: MergedNode[] } } | null };
      search: { nodes: MergedNode[] };
    };
  },
  ref: { repo: string; number: number },
): string[] {
  const closing = (answer.data.repository.issue?.closedByPullRequestsReferences.nodes ?? []).filter(
    (p) => p.merged && p.repository?.nameWithOwner.toLowerCase() === ref.repo.toLowerCase(),
  );
  const named = answer.data.search.nodes.filter((p) => p.title?.includes(`(#${ref.number})`));
  return [...new Set([...closing, ...named].flatMap((p) => p.mergeCommit?.oid ?? []))];
}

/** The highest `v<x.y.z>` of the tags; a pre-release or a moving major tag (`v1`) is none. */
export function newestRelease(tags: string[]): string | undefined {
  return tags
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
}

/** Seconds of the consecutive waits of a secondary limit: `gh` does not print `Retry-After` on an error. */
export const SECONDARY_BACKOFF = [60, 120, 300];
/** The longest wait for a primary limit, in seconds. */
const MAX_PRIMARY_WAIT = 3600;

/** A failed `gh` call that says it hit a rate limit (primary or secondary). */
export const isRateLimit = (text: string): boolean =>
  /rate limit|abuse detection|HTTP 429/i.test(text);

/** The `gh` subcommands that only read. */
const READ_COMMANDS =
  /^(pr (view|list|checks|diff)|issue (view|list)|repo view|run (view|list)|label list|search \S+)$/;

/**
 * Whether a `gh` call of the tracker only reads, so it may be repeated (#1617): `api` without a method or field flag
 * (`WRITE_FLAGS`), or a reading subcommand. Anything else counts as a write.
 */
export function isRead(args: string[]): boolean {
  if (args[0] === 'api' && args[1] === 'graphql')
    return args.some((a) => /^query=\s*(query\b|\{)/.test(a));
  if (args[0] === 'api') return !writes(args);
  return READ_COMMANDS.test(`${args[0]} ${args[1]}`);
}

// no answer at all, as gh (Go's net/http) words it
const NETWORK_ERROR =
  /error connecting to|connection (reset|refused|timed out|closed)|timeout|timed out|deadline exceeded|\bEOF\b|no such host|network is (unreachable|down)|no route to host|broken pipe|fetch failed|ECONN|ETIMEDOUT|EAI_AGAIN/i;

/** Why a failed read is worth repeating: HTTP 500, 502, 503, 504 or a network error; undefined for anything else. */
export function passingFailure(stderr: string): string | undefined {
  const status = /HTTP (\d{3})/.exec(stderr)?.[1];
  // an answer with a status is judged by it alone: the message of a 4xx may name a timeout
  if (status) return /^50[0234]$/.test(status) ? `HTTP ${status}` : undefined;
  return stderr
    .split('\n')
    .find((line) => NETWORK_ERROR.test(line))
    ?.trim();
}

// The repository a route or a GraphQL query names: owner and name.
const REPO_OF = /(?:^repos\/|repository\(owner:")([^/?"\n]+)(?:\/|",name:")([^/?"\n]+)/m;
// Flags that make `gh api` write (a field turns the default method into POST).
const WRITE_FLAGS = ['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input'];
const writes = (args: string[]): boolean =>
  args.some((a) => WRITE_FLAGS.includes(a) || a.startsWith('--method='));
/** Seconds before each repeat of a read that failed for a passing reason (#1617). */
const REPEAT_PAUSES = [5, 15, 30];

export type IssueText = {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
};

/** A pull request of the issue: head `<type>/<nr>-…` of the repository itself, into the base or another issue's branch. */
export type PullOfIssue = {
  number: number;
  url: string;
  state: 'open' | 'closed' | 'merged';
  /** The branch it targets (`base.ref`). */
  base: string;
  /** The head branch and its commit. */
  branch: string;
  head: string;
  /** The body closes the issue (`Closes #<nr>`). */
  closes: boolean;
};

export type PullState = {
  state: 'open' | 'closed' | 'merged';
  head: string;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  /** The last change of the pull request: when its head commit was committed (ms). */
  changedAt: number;
  /** Auto-merge is on (`autoMergeRequest`); GitHub does not say for which commit. */
  autoMerge: boolean;
};

/** The newest run of one check name (a check run or a commit status). */
export type CheckState = {
  name: string;
  state: 'pending' | 'pass' | 'fail';
  url: string;
  /** The id of the Actions job of a check run: its log is read by it. */
  job?: number;
};

export type MergeAnswer = { ok: true } | { ok: false; reason: string };
const OK: MergeAnswer = { ok: true };
/** A refused merge or auto-merge: the first line of what `gh` said. */
const refusal = (error: unknown): { ok: false; reason: string } => {
  const why = stderrOf(error).trim() || (error as Error).message;
  return { ok: false, reason: why.split('\n')[0] ?? why };
};

/** What the flow of one issue asks of GitHub. */
export type IssueGitHub = {
  issue(nr: number): Promise<IssueText>;
  /** The parent Feature of the issue; undefined without one. */
  parent(nr: number): Promise<IssueText | undefined>;
  /**
   * The pull requests of the issue into `base` or into a branch of another issue: the open ones and those closed since
   * the issue was last opened.
   */
  pulls(nr: number, base: string): Promise<PullOfIssue[]>;
  pull(number: number): Promise<PullState>;
  /** Changes the base of a pull request (#1882). */
  retarget(number: number, base: string): Promise<void>;
  /** The newest run of every check of `commit`. */
  checks(commit: string): Promise<CheckState[]>;
  /** The combined state of the checks of `commit` in one GraphQL read (#1834): pending while one runs or none reported. */
  checkState(commit: string): Promise<'pending' | 'success' | 'failure'>;
  /** The required status checks of the rulesets of `branch`, read once per run; none when they cannot be read. */
  requiredChecks(branch: string): Promise<string[]>;
  /** The commit at the tip of `branch`. */
  tip(branch: string): Promise<string>;
  /** The last lines of the log of a failed check; a note when there is none. */
  log(check: CheckState): Promise<string>;
  defaultBranch(): Promise<string>;
  /** Merges exactly `commit`: GitHub refuses when the head moved. */
  merge(number: number, commit: string, method: 'merge' | 'squash'): Promise<MergeAnswer>;
  /** Hands the merge to GitHub (#1834): auto-merge pinned to `commit`; GitHub refuses when the head moved. */
  enableAutoMerge(number: number, commit: string, method: 'merge' | 'squash'): Promise<MergeAnswer>;
  disableAutoMerge(number: number): Promise<void>;
  /** The branches of every open pull request; `head` is undefined for one of another repository. */
  openBranches(): Promise<{ head?: string; base: string }[]>;
  /** Removes a branch of the repository. */
  deleteBranch(branch: string): Promise<void>;
  closeIssue(nr: number): Promise<void>;
  addLabel(nr: number, label: string): Promise<void>;
  /** Removes a label; one the issue does not carry is no error. */
  removeLabel(nr: number, label: string): Promise<void>;
  /** Writes the comment whose first line is `marker`: an earlier one of the user's login is edited, else one is added. */
  upsertComment(nr: number, marker: string, body: string): Promise<void>;
  comment(nr: number, body: string): Promise<void>;
};

export type GhRun = (args: string[], env?: Record<string, string>) => Promise<string>;

/** The timeout of one `gh` call. */
export const GH_TIMEOUT_MS = 60_000;
/** The lines of a failed job log handed to a worker. */
export const LOG_LINES = 150;
/** Below this many calls left of a token's quota, the next read waits for its reset (#1792). */
export const HEADROOM = 1000;
/** The longest wait for the reset of a quota. */
const MAX_RESET_WAIT_MS = 3600_000;

const ghProcess: GhRun = (args, env) =>
  new Promise((resolve, reject) => {
    execFile(
      'gh',
      args,
      {
        encoding: 'utf8',
        timeout: GH_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        ...(env && { env: { ...process.env, ...env } }),
      },
      (error, stdout, stderr) => {
        // `gh api -i` writes the headers of a 304 to stdout and fails with `gh: HTTP 304`
        if (error) reject(Object.assign(error, { stderr: String(stderr), stdout: String(stdout) }));
        else resolve(String(stdout).trim());
      },
    );
  });

export const stderrOf = (error: unknown) => String((error as { stderr?: string }).stderr ?? '');
/** A failed call whose stderr names `status` (`/HTTP 404/`) answers undefined; any other failure is thrown. */
export const missing = (status: RegExp) => (error: unknown) => {
  if (status.test(stderrOf(error))) return undefined;
  throw error;
};
const stdoutOf = (error: unknown) => String((error as { stdout?: string }).stdout ?? '');

/** What a run counts of its `gh` calls (#1792): every call, the reads GitHub answered 304, the waits for a quota, and the points GraphQL queries cost (#1835). */
type Tally = { calls: number; notModified: number; limitWaits: number; points?: number };
/** The totals and their parts per `routeKey` (#1800) and per token, `app` or `login` (#1825). */
export type GhCounts = Tally & { byRoute: Record<string, Tally>; byToken: Record<string, Tally> };
const zero = (): Tally => ({ calls: 0, notModified: 0, limitWaits: 0 });
export const noCounts = (): GhCounts => ({ ...zero(), byRoute: {}, byToken: {} });
export function addCount(counts: GhCounts, kind: keyof Tally, route: string, token: string, n = 1) {
  const tallies = [counts, (counts.byRoute[route] ??= zero()), (counts.byToken[token] ??= zero())];
  for (const tally of tallies) tally[kind] = (tally[kind] ?? 0) + n;
}

// the parts of a route that name a thing (a ref, tag, label or login), which may hold slashes
const NAMED =
  /\/(commits|branches|compare|tags|labels|collaborators|refs)\/.+?(?=\/(?:check-runs|statuses|permission)$|$)/;

/** The key a call is counted under: no repository, number, commit, name or query value (#1800). */
export function routeKey(args: string[]): string {
  const [command, first = ''] = args;
  if (command !== 'api') return `${command} ${first}`;
  if (first === 'graphql')
    return `graphql:${/query=[^{]*\{\s*(\w+)/.exec(args.join(' '))?.[1] ?? 'other'}`;
  const route = args.find((a) => a.startsWith('repos/'));
  if (!route) return /^[a-z_]+$/.test(first) ? first : 'other';
  return route
    .replace(/\?.*/, '')
    .replace(/^repos\/[^/]+\/[^/]+/, 'repos/{repo}')
    .replace(NAMED, '/$1/*')
    .replace(/\/\d+(?=\/|$)/g, '/N');
}

/**
 * The quota state shared by the `ghCaller`s of a run: the calls left per token after its last answer, the wait for a
 * reset under way per token, and where the counts go.
 */
export type GhBudget = {
  count(kind: keyof Tally, route: string, token: string, n?: number): void;
  quota: Map<string, { remaining: number; reset: number }>;
  waits: Map<string, Promise<void>>;
};

export function ghBudget(count: GhBudget['count'] = () => {}): GhBudget {
  return { count, quota: new Map(), waits: new Map() };
}

export type GitHubOptions = {
  repo: string;
  log?: (text: string) => void;
  /** The quota and counts shared with the other callers of the run; default: one of its own. */
  budget?: GhBudget;
  /** The installation token for the reads of `repo` (#1825); without it every call goes with the login. */
  app?: AppReads;
  /** Calls left below which a read waits for the reset (`HEADROOM`). */
  headroom?: number;
  /** Tests replace the process and the clock. */
  gh?: GhRun;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/** A `gh` caller; `forget` drops the cached reads of an issue or pull request before a write its route does not name. */
export type GhCall = ((...args: string[]) => Promise<string>) & { forget(nr: number): void };

/** The status, headers (lower case) and body of the output of `gh api -i`; output without a status line is all body. */
export function parseIncluded(output: string): {
  status: number;
  headers: Map<string, string>;
  body: string;
} {
  if (!/^HTTP\/\S+ \d{3}/.test(output)) return { status: 0, headers: new Map(), body: output };
  const split = /\r?\n\r?\n/.exec(output);
  const head = split ? output.slice(0, split.index) : output;
  const body = split ? output.slice(split.index + split[0].length) : '';
  const [statusLine = '', ...lines] = head.split(/\r?\n/);
  const headers = new Map<string, string>();
  for (const line of lines) {
    const at = line.indexOf(':');
    if (at > 0) headers.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
  }
  return { status: Number(/^HTTP\/\S+ (\d{3})/.exec(statusLine)?.[1] ?? 0), headers, body };
}

/** `api <route>` or `api <route> --paginate --slurp`: the reads that are conditional. A job log is not. */
function conditional(args: string[]): { route: string; slurp: boolean } | undefined {
  const [command, route, ...rest] = args;
  if (command !== 'api' || !route || route.startsWith('-') || /\/logs(\?|$)/.test(route))
    return undefined;
  if (rest.length === 0) return { route, slurp: false };
  if (rest.length === 2 && rest.includes('--paginate') && rest.includes('--slurp'))
    return { route, slurp: true };
  return undefined;
}

/** The issue and pull request numbers a route names. */
const numbersOf = (route: string) =>
  [...route.matchAll(/\/(?:issues|pulls)\/(\d+)(?=[/?]|$)/g)].map((m) => Number(m[1]));

/**
 * `gh` with the repeat rules of the tracker: reads are repeated on 5xx, reads and writes wait on a rate limit. A read
 * `api <route>` is conditional (#1792): it sends the ETag of the last answer for this route and token, and a 304 (which
 * does not count against the quota) returns that answer. A write drops the entries of the issues and pull requests its
 * route names and the lists of pull requests, and is never cached. Below `headroom` calls left of a token, its next
 * read waits for the reset.
 */
export function ghCaller({
  repo,
  app,
  log,
  budget = ghBudget(),
  headroom = HEADROOM,
  gh = ghProcess,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = Date.now,
}: GitHubOptions): GhCall {
  const cache = new Map<string, { etag: string; body: string }>();

  const forget = (nr: number) => {
    const named = new RegExp(`/(issues|pulls)/${nr}([/?]|$)`);
    for (const key of cache.keys()) if (named.test(key) || /\/pulls\?/.test(key)) cache.delete(key);
  };

  /** Waits for the reset of the quota of `token` when fewer than `headroom` calls are left; one wait per token. */
  const keepHeadroom = async (token: string, route: string) => {
    const quota = budget.quota.get(token);
    if (!quota || quota.remaining >= headroom) return;
    const ms = Math.min(MAX_RESET_WAIT_MS, quota.reset * 1000 - now());
    if (ms <= 0) {
      budget.quota.delete(token);
      return;
    }
    budget.count('limitWaits', route, token);
    let wait = budget.waits.get(token);
    if (!wait) {
      const until = new Date(now() + ms).toISOString().slice(11, 19);
      log?.(
        `gh: ${quota.remaining} calls left of the core quota of the ${token}, below ${headroom}: waits until ${until} UTC`,
      );
      wait = sleep(ms).finally(() => {
        budget.waits.delete(token);
        budget.quota.delete(token);
      });
      budget.waits.set(token, wait);
    }
    await wait;
  };

  const note = (token: string, headers: Map<string, string>) => {
    const remaining = Number(headers.get('x-ratelimit-remaining') ?? NaN);
    const reset = Number(headers.get('x-ratelimit-reset'));
    const core = headers.get('x-ratelimit-resource') === 'core';
    if (core && Number.isFinite(remaining) && Number.isFinite(reset))
      budget.quota.set(token, { remaining, reset });
  };

  /** One call with `token` (`app token` or `login`): conditional for a plain read; a write drops what it changes. */
  const once = async (args: string[], token: string, env?: Record<string, string>) => {
    const reads = isRead(args);
    const counted = routeKey(args);
    if (reads) await keepHeadroom(token, counted);
    const read = reads ? conditional(args) : undefined;
    budget.count('calls', counted, token);
    if (!read) {
      if (!reads)
        for (const nr of numbersOf(args.find((a) => a.startsWith('repos/')) ?? '')) forget(nr);
      const out = await gh(args, env);
      const cost = Number(/"rateLimit":\s*\{\s*"cost":\s*(\d+)/.exec(out)?.[1]);
      if (cost) budget.count('points', counted, token, cost);
      return out;
    }
    const key = `${token} ${read.route}`;
    const held = cache.get(key);
    const wrap = (body: string) => (read.slurp ? `[${body}]` : body);
    let answer;
    try {
      answer = parseIncluded(
        await gh(
          ['api', read.route, '-i', ...(held ? ['-H', `If-None-Match: ${held.etag}`] : [])],
          env,
        ),
      );
    } catch (error) {
      const included = parseIncluded(stdoutOf(error));
      note(token, included.headers);
      if (held && (included.status === 304 || /HTTP 304/.test(stderrOf(error)))) {
        budget.count('notModified', counted, token);
        return wrap(held.body);
      }
      throw error;
    }
    note(token, answer.headers);
    // more than one page: the whole list, unconditional
    if (read.slurp && /rel="next"/.test(answer.headers.get('link') ?? '')) {
      cache.delete(key);
      budget.count('calls', counted, token);
      return gh(args, env);
    }
    const body = answer.body.trim();
    const etag = answer.headers.get('etag');
    if (etag) cache.set(key, { etag, body });
    else cache.delete(key);
    return wrap(body);
  };

  const call = async (...args: string[]) => {
    let repeats = 0;
    let limits = 0;
    const route = routeKey(args);
    const named = REPO_OF.exec(args.join('\n'))?.slice(1).join('/');
    // a read of the run's repository (a GraphQL query of it too) goes with the app, unless the app may not read its route
    let viaApp =
      isRead(args) &&
      (named ?? args[args.indexOf('--repo') + 1])?.toLowerCase() === repo.toLowerCase() &&
      !app?.denied.has(route);
    let renewed = false;
    let stale = false;
    for (;;) {
      const token = viaApp ? await app?.token(stale) : undefined;
      stale = false;
      const env = token ? { GH_TOKEN: token } : undefined;
      const who = token ? 'app' : 'login';
      try {
        return await once(args, who, env);
      } catch (error) {
        const stderr = stderrOf(error);
        if (!isRead(args) && !isRateLimit(stderr)) throw error;
        if (token && /HTTP 401/.test(stderr)) {
          // the token is renewed once per call; a second 401 reads with the login
          viaApp = !renewed;
          renewed = stale = true;
          continue;
        }
        if (token && /Resource not accessible by integration/.test(stderr)) {
          viaApp = false;
          // the permission the installation lacks; the others every installation of the loop grants
          const lacks =
            /check-|statuses|actions/.exec(route)?.[0].replace('check-', 'checks') ?? 'a';
          if (!app!.denied.has(route))
            log?.(`gh: the GitHub App lacks ${lacks} read permission for ${route}: login reads it`);
          app!.denied.add(route);
          continue;
        }
        // the batched read neither waits nor repeats: REST reads its pull requests at once (#1835)
        if (route === 'graphql:pulls') throw error;
        if (isRateLimit(stderr)) {
          // the quota of the token that was refused: the app's own for the app
          const wait = await limitWait((a) => gh(a, env), limits, now);
          if (!wait) throw error;
          limits++;
          budget.count('limitWaits', route, who);
          const { headers } = parseIncluded(stdoutOf(error));
          const quota = headers.get('x-ratelimit-resource') ?? wait.resource;
          const command = args.slice(0, args[0] === 'api' ? 1 : 2).join(' ');
          log?.(`gh ${command}: ${quota ? `${quota} ` : ''}rate limit, waits ${wait.seconds} s`);
          await sleep(wait.seconds * 1000);
          continue;
        }
        const reason = passingFailure(stderr);
        const pause = REPEAT_PAUSES[repeats];
        if (!reason || pause === undefined) throw error;
        repeats++;
        log?.(`gh ${args.slice(0, 2).join(' ')} failed (${reason}): repeats in ${pause} s`);
        await sleep(pause * 1000);
      }
    }
  };
  return Object.assign(call, { forget });
}

/**
 * The wait for the `limits`-th rate limit in a row: until the reset of the exhausted quota of `gh api rate_limit` that
 * resets last, else the backoff of a secondary limit; undefined when no more waits are allowed.
 */
async function limitWait(gh: GhRun, limits: number, now: () => number) {
  const secondary = SECONDARY_BACKOFF[limits];
  if (secondary === undefined) return undefined;
  try {
    const answer = JSON.parse(await gh(['api', 'rate_limit']));
    const all = Object.entries<{ remaining: number; reset: number }>(answer.resources ?? {});
    const spent = all
      .filter(([, r]) => r.remaining === 0)
      .sort(([, a], [, b]) => b.reset - a.reset);
    if (spent[0]) {
      const [resource, { reset }] = spent[0];
      const left = Math.ceil(reset - now() / 1000);
      return { resource, seconds: Math.min(MAX_PRIMARY_WAIT, Math.max(1, left)) };
    }
  } catch {
    // unreadable: the backoff
  }
  return { resource: undefined, seconds: secondary };
}

type RestIssue = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  labels: { name: string }[];
  created_at: string;
};
type RestPull = {
  number: number;
  html_url: string;
  state: string;
  merged_at: string | null;
  closed_at: string | null;
  body: string | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
};
type CheckRun = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  app?: { slug?: string } | null;
};
type WorkflowRun = { id: number; workflow_id: number; status: string };
type PullView = {
  state: string;
  headRefOid: string;
  mergeable: string;
  commits: { oid: string; committedDate: string }[];
  autoMergeRequest?: object | null;
};
type Rule = { parameters?: { required_status_checks?: { context: string }[] } };
type Status = { context: string; state: string; target_url: string | null; updated_at: string };
type Nodes<T> = { totalCount: number; nodes: T[] };
type GraphPull = Omit<PullView, 'commits'> & { commits: Nodes<{ commit: GraphCommit }> };
type Suite = Pick<WorkflowRun, 'status'> & { app: CheckRun['app']; checkRuns: Nodes<CheckRun> };
type Run = { id: number; workflow: { databaseId: number } };
/** The head of a pull request in the answer of `pullsQuery`. */
type GraphCommit = PullView['commits'][number] & {
  statusCheckRollup: { state: string } | null;
  status: { contexts: Status[] } | null;
  checkSuites: Nodes<Suite & { workflowRun: Run | null }>;
};
type Comment = { id: number; body: string | null; user: { login?: string } | null };

const text = (issue: RestIssue): IssueText => ({
  number: issue.number,
  title: issue.title,
  body: issue.body ?? '',
  state: issue.state === 'closed' ? 'closed' : 'open',
  labels: issue.labels.map((l) => l.name),
});

// A passing end of a check run: skipped and neutral do not block.
const PASSED = new Set(['success', 'neutral', 'skipped']);

/**
 * The newest run per check name: check runs (the highest id wins) and commit statuses (the newest wins). A check run of
 * a workflow run that a newer run of its workflow replaced is `pending` until that one is completed, then dropped.
 */
export function newestChecks(
  runs: CheckRun[],
  statuses: Status[],
  workflowRuns: WorkflowRun[] = [],
): CheckState[] {
  const byId = [...workflowRuns].sort((a, b) => a.id - b.id);
  const latest = new Map(byId.map((w) => [w.workflow_id, w]));
  const replacedBy = new Map(byId.map((w) => [String(w.id), latest.get(w.workflow_id)!]));
  const newest = new Map<string, CheckRun>();
  for (let run of runs) {
    const of = /\/actions\/runs\/(\d+)\//.exec(run.html_url)?.[1] ?? '';
    const by = run.app?.slug === 'github-actions' ? replacedBy.get(of) : undefined;
    if (by && String(by.id) !== of) {
      if (by.status === 'completed') continue;
      run = { ...run, status: 'queued' };
    }
    const held = newest.get(run.name);
    if (!held || run.id > held.id) newest.set(run.name, run);
  }
  const fromRuns = [...newest.values()].map((run): CheckState => ({
    name: run.name,
    state:
      run.status !== 'completed' ? 'pending' : PASSED.has(run.conclusion ?? '') ? 'pass' : 'fail',
    url: run.html_url,
    ...(run.app?.slug === 'github-actions' && { job: run.id }),
  }));
  const contexts = new Map<string, Status>();
  for (const status of statuses) {
    const held = contexts.get(status.context);
    if (!held || Date.parse(status.updated_at) > Date.parse(held.updated_at))
      contexts.set(status.context, status);
  }
  const fromStatuses = [...contexts.values()].map((status): CheckState => ({
    name: status.context,
    state: status.state === 'success' ? 'pass' : status.state === 'pending' ? 'pending' : 'fail',
    url: status.target_url ?? '',
  }));
  return [...fromRuns, ...fromStatuses];
}

/** The checks of a head of `pullsQuery` as `checks` reads them with REST (#1835); undefined when a list was cut. */
export function graphChecks({ checkSuites: suites, status }: GraphCommit) {
  const lists = [suites, ...suites.nodes.map((s) => s.checkRuns)];
  if (lists.some((list) => list.totalCount !== list.nodes.length)) return undefined;
  return newestChecks(
    suites.nodes.flatMap((s) => s.checkRuns.nodes.map((run) => ({ ...run, app: s.app }))),
    status?.contexts ?? [],
    suites.nodes.flatMap(({ workflowRun: w, status }) =>
      w ? [{ id: w.id, workflow_id: w.workflow.databaseId, status }] : [],
    ),
  );
}

/** The state of a pull request from `gh pr view --json` or the batched query: the last change is its head's commit. */
function pullState(view: PullView): PullState {
  const head = view.commits.find((c) => c.oid === view.headRefOid) ?? view.commits.at(-1);
  const [state, mergeable] = [view.state.toLowerCase(), view.mergeable as PullState['mergeable']];
  return {
    state: state === 'merged' || state === 'open' ? state : 'closed',
    head: view.headRefOid,
    mergeable: /^(MERGEABLE|CONFLICTING)$/.test(mergeable) ? mergeable : 'UNKNOWN',
    changedAt: Date.parse(head?.committedDate ?? ''),
    autoMerge: Boolean(view.autoMergeRequest),
  };
}

const branchOfIssue = (nr: number | string = '\\d+') => new RegExp(`^[a-z]+/${nr}-`);
/** A GraphQL answer with its states in lower case, as REST writes them (#1835). */
export const restCase = (out: string) =>
  out.replace(/"(state|status|conclusion)":\s*"\w+"/g, (value) => value.toLowerCase());

/** The GitHub of the flow over `gh`. */
export function createGitHub(options: GitHubOptions): IssueGitHub {
  const { repo, log, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) } = options;
  const { now = Date.now } = options;
  const gh = ghCaller(options);
  const api = async <T,>(route: string): Promise<T> => JSON.parse(await gh('api', route)) as T;
  const pages = async <T,>(route: string): Promise<T[]> =>
    (JSON.parse(await gh('api', route, '--paginate', '--slurp')) as T[][]).flat();
  /** A write on a route of the repository with its fields. */
  const write = (method: string, route: string, ...fields: string[]) =>
    gh('api', '-X', method, `repos/${repo}/${route}`, ...fields.flatMap((f) => ['-f', f]));
  /** `gh pr <command> <number>` of the repository. */
  const pr = (command: string, number: number, ...rest: string[]) =>
    gh('pr', command, String(number), '--repo', repo, ...rest);
  let login: string | undefined;
  let defaultBranch: string | undefined;
  let required: Promise<string[]> | undefined;
  /** The issue of each pull request `pulls` read: a merge drops the cached reads of the issue it closes too. */
  const issueOf = new Map<number, number>();

  /** The reads of `pull` of the open window, per pull request (#1835): nothing is kept past its query. */
  let window: Map<number, ((state?: PullState) => void)[]> | undefined;
  /** The heads the last query saw: their checks serve the check reads of the same turn. */
  let heads = new Map<string, { at: number; rollup: string; checks?: CheckState[] }>();
  const fresh = (commit: string) =>
    [heads.get(commit)].find((held) => held && now() - held.at <= BATCH_KEEP_MS);
  /** The reads of one window: two or more pull requests in one GraphQL query; one, or a failed query, with REST. */
  const readTogether = async () => {
    const asked = window ?? new Map<number, never>();
    window = undefined;
    heads = new Map();
    const states = new Map<number, PullState>();
    try {
      const query = pullsQuery(repo, [...asked.keys()]);
      const out = asked.size > 1 ? restCase(await gh('api', 'graphql', '-f', query)) : '{}';
      for (const [key, view] of Object.entries<GraphPull>(JSON.parse(out).data?.pulls ?? {})) {
        const commits = view.commits.nodes.map((node) => node.commit);
        for (const c of commits) {
          const rollup = c.statusCheckRollup?.state.toUpperCase() ?? '';
          heads.set(c.oid, { at: now(), rollup, checks: graphChecks(c) });
        }
        states.set(Number(key.slice(1)), pullState({ ...view, commits }));
      }
    } catch (error) {
      states.clear();
      const { reason } = refusal(error);
      log?.(`gh: the query of ${asked.size} pull requests failed, REST reads them: ${reason}`);
    }
    for (const [nr, reads] of asked) for (const read of reads) read(states.get(nr));
  };
  const together = (number: number) =>
    new Promise<PullState | undefined>((read) => {
      if (!window) void sleep(BATCH_WINDOW_MS).then(readTogether, readTogether);
      (window ??= new Map()).set(number, [...(window.get(number) ?? []), read]);
    });

  const sameRepo = (p: RestPull) => p.head.repo?.full_name.toLowerCase() === repo.toLowerCase();

  const pullOf = (p: RestPull, nr: number): PullOfIssue => ({
    number: p.number,
    url: p.html_url,
    state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed',
    base: p.base.ref,
    branch: p.head.ref,
    head: p.head.sha,
    closes: closesIssue(p.body, nr),
  });

  return {
    async issue(nr) {
      return text(await api<RestIssue>(`repos/${repo}/issues/${nr}`));
    },

    parent(nr) {
      return api<RestIssue>(`repos/${repo}/issues/${nr}/parent`).then(text, missing(/HTTP 404/));
    },

    async pulls(nr, base) {
      // into the base or stacked on another issue's branch (#1882): the lists are read without a base, filtered here
      const into = (p: RestPull) => p.base.ref === base || branchOfIssue().test(p.base.ref);
      const own = (p: RestPull) => sameRepo(p) && branchOfIssue(nr).test(p.head.ref) && into(p);
      const open = await pages<RestPull>(`repos/${repo}/pulls?state=open&per_page=100`);
      // the issue counts as opened at its creation or at its last reopening
      const issue = await api<RestIssue>(`repos/${repo}/issues/${nr}`);
      const reopened = (
        await pages<{ event: string; created_at: string }>(
          `repos/${repo}/issues/${nr}/events?per_page=100`,
        )
      )
        .filter((e) => e.event === 'reopened')
        .map((e) => e.created_at)
        .sort()
        .pop();
      const since = Date.parse(reopened ?? issue.created_at);
      // the newest closed pull requests first: one page holds the recent ones
      const closed = (
        await api<RestPull[]>(
          `repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`,
        )
      ).filter((p) => p.closed_at && Date.parse(p.closed_at) >= since);
      const mine = [...open, ...closed].filter(own);
      for (const p of mine) issueOf.set(p.number, nr);
      return mine.map((p) => pullOf(p, nr)).sort((a, b) => a.number - b.number);
    },

    async pull(number) {
      const fields = 'state,headRefOid,mergeable,commits,autoMergeRequest';
      return (
        (await together(number)) ??
        pullState(JSON.parse(await pr('view', number, '--json', fields)) as PullView)
      );
    },

    async retarget(number, base) {
      // the route names the pull request: its cached reads and the lists of pull requests are dropped
      await write('PATCH', `pulls/${number}`, `base=${base}`);
    },

    async checkState(commit) {
      const state =
        fresh(commit)?.rollup ??
        JSON.parse(await gh('api', 'graphql', '-f', checkStateQuery(repo, commit))).data.checkState
          .object?.statusCheckRollup?.state ??
        '';
      return state === 'SUCCESS' ? 'success' : /FAILURE|ERROR/.test(state) ? 'failure' : 'pending';
    },

    async checks(commit) {
      // a red check is read with REST: the worker gets its job and log from there
      const held = fresh(commit)?.checks;
      if (held?.every((c) => c.state !== 'fail')) return held;
      // read before the check runs: a run completed here has all its jobs in the next answer
      const workflowRuns = (
        await pages<{ workflow_runs: WorkflowRun[] }>(
          `repos/${repo}/actions/runs?head_sha=${commit}&per_page=100`,
        )
      ).flatMap((page) => page.workflow_runs);
      const runs = (
        await pages<{ check_runs: CheckRun[] }>(
          `repos/${repo}/commits/${commit}/check-runs?filter=all&per_page=100`,
        )
      ).flatMap((page) => page.check_runs);
      const statuses = await pages<Status>(`repos/${repo}/commits/${commit}/statuses?per_page=100`);
      return newestChecks(runs, statuses, workflowRuns);
    },

    requiredChecks(branch) {
      return (required ??= pages<Rule>(`repos/${repo}/rules/branches/${branch}?per_page=100`).then(
        (rules) =>
          rules.flatMap((r) => r.parameters?.required_status_checks ?? []).map((c) => c.context),
        () => [],
      ));
    },

    async tip(branch) {
      return (await api<{ sha: string }>(`repos/${repo}/commits/${branch}`)).sha;
    },

    async log(check) {
      if (check.job === undefined)
        return `no log: ${check.name} is no job of GitHub Actions (${check.url})`;
      try {
        const lines = (await gh('api', `repos/${repo}/actions/jobs/${check.job}/logs`)).split('\n');
        return lines.slice(-LOG_LINES).join('\n');
      } catch (error) {
        return `no log of ${check.url}: ${stderrOf(error).trim().split('\n')[0]}`;
      }
    },

    async defaultBranch() {
      defaultBranch ??= (await api<{ default_branch: string }>(`repos/${repo}`)).default_branch;
      return defaultBranch;
    },

    async merge(number, commit, method) {
      // the route names the pull request only: the issue it closes changes too
      const issue = issueOf.get(number);
      if (issue !== undefined) gh.forget(issue);
      const fields = [`sha=${commit}`, `merge_method=${method}`];
      return write('PUT', `pulls/${number}/merge`, ...fields).then(() => OK, refusal);
    },

    async enableAutoMerge(number, commit, method) {
      const pin = `--auto --${method} --match-head-commit ${commit}`.split(' ');
      return pr('merge', number, ...pin).then(() => OK, refusal);
    },

    async disableAutoMerge(number) {
      await pr('merge', number, '--disable-auto');
    },

    async openBranches() {
      const open = await pages<RestPull>(`repos/${repo}/pulls?state=open&per_page=100`);
      return open.map((p) => ({ ...(sameRepo(p) && { head: p.head.ref }), base: p.base.ref }));
    },

    async deleteBranch(branch) {
      // a `#` or `?` of a name must not cut the route short: it would name another branch
      const ref = branch.split('/').map(encodeURIComponent).join('/');
      await write('DELETE', `git/refs/heads/${ref}`);
    },

    async closeIssue(nr) {
      await write('PATCH', `issues/${nr}`, 'state=closed', 'state_reason=completed');
    },

    async addLabel(nr, label) {
      await write('POST', `issues/${nr}/labels`, `labels[]=${label}`);
    },

    async removeLabel(nr, label) {
      const route = `issues/${nr}/labels/${encodeURIComponent(label)}`;
      await write('DELETE', route).catch(missing(/HTTP 404/));
    },

    async upsertComment(nr, marker, body) {
      login ??= await gh('api', 'user', '--jq', '.login');
      const comments = await pages<Comment>(`repos/${repo}/issues/${nr}/comments?per_page=100`);
      // anyone can write the marker: only a comment of the user's login is edited
      const own = comments.find(
        (c) => c.user?.login === login && (c.body ?? '').split('\n')[0] === marker,
      );
      gh.forget(nr);
      if (own) await write('PATCH', `issues/comments/${own.id}`, `body=${body}`);
      else await write('POST', `issues/${nr}/comments`, `body=${body}`);
    },

    async comment(nr, body) {
      await write('POST', `issues/${nr}/comments`, `body=${body}`);
    },
  };
}
