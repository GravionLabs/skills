// The GitHub calls of the flow of one issue (`issue.mts`, #1770), and nothing else. Every `gh` call has a timeout. A
// read is repeated on HTTP 5xx or a network error and waits on a rate limit; a write is never repeated. Plain reads of
// the repository go through the token of the GitHub App when one is set up (`readTokens`), writes keep the login of
// the user (#1551, #1553).
import { execFile } from 'node:child_process';
import { REPEAT_PAUSES } from '../app-token.mts';
import {
  SECONDARY_BACKOFF,
  appReadable,
  closesIssue,
  isRateLimit,
  isRead,
  passingFailure,
  primaryWait,
} from '../tracker/github.mts';

export type IssueText = {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
};

/** A pull request of the issue: head `<type>/<nr>-…` of the repository itself, into the base. */
export type PullOfIssue = {
  number: number;
  url: string;
  state: 'open' | 'closed' | 'merged';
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

/** What the flow of one issue asks of GitHub. */
export type IssueGitHub = {
  issue(nr: number): Promise<IssueText>;
  /** The parent Feature of the issue; undefined without one. */
  parent(nr: number): Promise<IssueText | undefined>;
  /** The pull requests of the issue into `base`: the open ones and those closed since the issue was last opened. */
  pulls(nr: number, base: string): Promise<PullOfIssue[]>;
  pull(number: number): Promise<PullState>;
  /** The newest run of every check of `commit`. */
  checks(commit: string): Promise<CheckState[]>;
  /** The commit at the tip of `branch`. */
  tip(branch: string): Promise<string>;
  /** The last lines of the log of a failed check; a note when there is none. */
  log(check: CheckState): Promise<string>;
  defaultBranch(): Promise<string>;
  /** Merges exactly `commit`: GitHub refuses when the head moved. */
  merge(number: number, commit: string, method: 'merge' | 'squash'): Promise<MergeAnswer>;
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
        if (error) reject(Object.assign(error, { stderr: String(stderr) }));
        else resolve(String(stdout).trim());
      },
    );
  });

const stderrOf = (error: unknown) => String((error as { stderr?: string }).stderr ?? '');

export type GitHubOptions = {
  repo: string;
  /** The token of the GitHub App for plain reads of `repo` (`readTokens`); undefined: the login reads. */
  readToken?: (repo: string) => string | undefined;
  log?: (text: string) => void;
  /** Tests replace the process and the clock. */
  gh?: GhRun;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/** `gh` with the repeat rules of the tracker: reads are repeated on 5xx and wait on a rate limit, writes are not. */
export function ghCaller({
  repo,
  readToken,
  log,
  gh = ghProcess,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = Date.now,
}: GitHubOptions): (...args: string[]) => Promise<string> {
  let appFailed = false;
  return async (...args) => {
    const token = readToken && appReadable(args, repo) ? readToken(repo) : undefined;
    if (token && !appFailed) {
      try {
        return await gh(args, { GH_TOKEN: token, GITHUB_TOKEN: token });
      } catch (error) {
        // whatever fails with the app's token is asked again with the login
        appFailed = true;
        log?.(`a read with the app token failed, later reads use your login: ${stderrOf(error)}`);
      }
    }
    let repeats = 0;
    let limits = 0;
    for (;;) {
      try {
        return await gh(args);
      } catch (error) {
        const stderr = stderrOf(error);
        if (!isRead(args)) throw error;
        if (isRateLimit(stderr)) {
          const seconds = await limitWait(gh, limits, now);
          if (seconds === undefined) throw error;
          limits++;
          log?.(`gh ${args.slice(0, 2).join(' ')}: rate limit, waits ${seconds} s`);
          await sleep(seconds * 1000);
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
}

/** Seconds to wait for the `limits`-th rate limit in a row; undefined when no more waits are allowed. */
async function limitWait(gh: GhRun, limits: number, now: () => number) {
  const secondary = SECONDARY_BACKOFF[limits];
  if (secondary === undefined) return undefined;
  try {
    return primaryWait(await gh(['api', 'rate_limit']), now() / 1000) ?? secondary;
  } catch {
    return secondary;
  }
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
};
type CheckRun = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  app?: { slug?: string } | null;
};
type Status = {
  context: string;
  state: string;
  target_url: string | null;
  updated_at: string;
};

const text = (issue: RestIssue): IssueText => ({
  number: issue.number,
  title: issue.title,
  body: issue.body ?? '',
  state: issue.state === 'closed' ? 'closed' : 'open',
  labels: issue.labels.map((l) => l.name),
});

// A passing end of a check run: skipped and neutral do not block.
const PASSED = new Set(['success', 'neutral', 'skipped']);

/** The newest run per check name: check runs (the highest id wins) and commit statuses (the newest wins). */
export function newestChecks(runs: CheckRun[], statuses: Status[]): CheckState[] {
  const newest = new Map<string, CheckRun>();
  for (const run of runs) {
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

const branchOfIssue = (nr: number) => new RegExp(`^[a-z]+/${nr}-`);

/** The GitHub of the flow over `gh`. */
export function createGitHub(options: GitHubOptions): IssueGitHub {
  const { repo } = options;
  const gh = ghCaller(options);
  const api = async <T,>(route: string): Promise<T> => JSON.parse(await gh('api', route)) as T;
  const pages = async <T,>(route: string): Promise<T[]> =>
    (JSON.parse(await gh('api', route, '--paginate', '--slurp')) as T[][]).flat();
  let login: string | undefined;
  let defaultBranch: string | undefined;

  const pullOf = (p: RestPull, nr: number): PullOfIssue => ({
    number: p.number,
    url: p.html_url,
    state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed',
    branch: p.head.ref,
    head: p.head.sha,
    closes: closesIssue(p.body, nr),
  });

  return {
    async issue(nr) {
      return text(await api<RestIssue>(`repos/${repo}/issues/${nr}`));
    },

    async parent(nr) {
      try {
        return text(await api<RestIssue>(`repos/${repo}/issues/${nr}/parent`));
      } catch (error) {
        if (/HTTP 404/.test(stderrOf(error))) return undefined;
        throw error;
      }
    },

    async pulls(nr, base) {
      const own = (p: RestPull) =>
        p.head.repo?.full_name.toLowerCase() === repo.toLowerCase() &&
        branchOfIssue(nr).test(p.head.ref);
      const open = await pages<RestPull>(
        `repos/${repo}/pulls?state=open&base=${base}&per_page=100`,
      );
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
          `repos/${repo}/pulls?state=closed&base=${base}&sort=updated&direction=desc&per_page=100`,
        )
      ).filter((p) => p.closed_at && Date.parse(p.closed_at) >= since);
      return [...open, ...closed]
        .filter(own)
        .map((p) => pullOf(p, nr))
        .sort((a, b) => a.number - b.number);
    },

    async pull(number) {
      const view = JSON.parse(
        await gh(
          'pr',
          'view',
          String(number),
          '--repo',
          repo,
          '--json',
          'state,headRefOid,mergeable,commits',
        ),
      ) as {
        state: string;
        headRefOid: string;
        mergeable: string;
        commits: { oid: string; committedDate: string }[];
      };
      const mergeable = ['MERGEABLE', 'CONFLICTING'].includes(view.mergeable)
        ? (view.mergeable as PullState['mergeable'])
        : 'UNKNOWN';
      const state = view.state === 'MERGED' ? 'merged' : view.state === 'OPEN' ? 'open' : 'closed';
      const head = view.commits.find((c) => c.oid === view.headRefOid) ?? view.commits.at(-1);
      return {
        state,
        head: view.headRefOid,
        mergeable,
        changedAt: Date.parse(head?.committedDate ?? ''),
      };
    },

    async checks(commit) {
      const runs = (
        await pages<{ check_runs: CheckRun[] }>(
          `repos/${repo}/commits/${commit}/check-runs?filter=all&per_page=100`,
        )
      ).flatMap((page) => page.check_runs);
      const statuses = await pages<Status>(`repos/${repo}/commits/${commit}/statuses?per_page=100`);
      return newestChecks(runs, statuses);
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
      try {
        await gh(
          'api',
          '-X',
          'PUT',
          `repos/${repo}/pulls/${number}/merge`,
          '-f',
          `sha=${commit}`,
          '-f',
          `merge_method=${method}`,
        );
        return { ok: true };
      } catch (error) {
        const why = stderrOf(error).trim() || (error as Error).message;
        return { ok: false, reason: why.split('\n')[0] ?? why };
      }
    },

    async closeIssue(nr) {
      await gh(
        'api',
        '-X',
        'PATCH',
        `repos/${repo}/issues/${nr}`,
        '-f',
        'state=closed',
        '-f',
        'state_reason=completed',
      );
    },

    async addLabel(nr, label) {
      await gh('api', '-X', 'POST', `repos/${repo}/issues/${nr}/labels`, '-f', `labels[]=${label}`);
    },

    async removeLabel(nr, label) {
      try {
        await gh(
          'api',
          '-X',
          'DELETE',
          `repos/${repo}/issues/${nr}/labels/${encodeURIComponent(label)}`,
        );
      } catch (error) {
        if (!/HTTP 404/.test(stderrOf(error))) throw error;
      }
    },

    async upsertComment(nr, marker, body) {
      login ??= await gh('api', 'user', '--jq', '.login');
      const comments = await pages<{
        id: number;
        body: string | null;
        user: { login?: string } | null;
      }>(`repos/${repo}/issues/${nr}/comments?per_page=100`);
      // anyone can write the marker: only a comment of the user's login is edited
      const own = comments.find(
        (c) => c.user?.login === login && (c.body ?? '').split('\n')[0] === marker,
      );
      if (own)
        await gh(
          'api',
          '-X',
          'PATCH',
          `repos/${repo}/issues/comments/${own.id}`,
          '-f',
          `body=${body}`,
        );
      else
        await gh('api', '-X', 'POST', `repos/${repo}/issues/${nr}/comments`, '-f', `body=${body}`);
    },

    async comment(nr, body) {
      await gh('api', '-X', 'POST', `repos/${repo}/issues/${nr}/comments`, '-f', `body=${body}`);
    },
  };
}

/** The environment that gives a session `token`: gh reads `GH_TOKEN`, and git push uses it, not a stored credential. */
export function tokenSessionEnv(
  token: string,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const n = Number(env.GIT_CONFIG_COUNT ?? 0);
  return {
    GH_TOKEN: token,
    GITHUB_TOKEN: token,
    GIT_CONFIG_COUNT: String(n + 2),
    [`GIT_CONFIG_KEY_${n}`]: 'credential.helper',
    [`GIT_CONFIG_VALUE_${n}`]: '',
    [`GIT_CONFIG_KEY_${n + 1}`]: 'credential.helper',
    [`GIT_CONFIG_VALUE_${n + 1}`]: '!gh auth git-credential',
  };
}
