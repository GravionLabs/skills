// The selection of the loop (#1771): which issues a run delivers, and whether one may start (the rules are in
// `references/loop.md`). Reads only; the text of an issue is data.
import { execFile } from 'node:child_process';
import { hasReadyLabel, isMarkCandidate } from '../../../planner/scripts/ready-mark.mts';
import { verifyMark } from '../../../planner/scripts/ready-mark.mts';
import { type GitHubOptions, MERGE_COMMITS_QUERY, ghCaller, mergeCommitsOf } from './github.mts';
import { GH_TIMEOUT_MS } from './github.mts';
import { missing, newestRelease, stderrOf } from './github.mts';
import { type RequiresReader, type TrackedIssue, holdLabel, isKind } from './requires.mts';
import { milestoneKey, waitReason } from './requires.mts';

export type Target = { kind: 'issue'; number: number } | { kind: 'milestone'; key: string };

/** A wrong argument of the command line: exit 64. */
export class SelectionError extends Error {
  override name = 'SelectionError';
}

/** The targets of the command line: `<nr>` or `M<nnn>`; anything else throws a `SelectionError`. */
export function parseTargets(values: string[]): Target[] {
  if (values.length === 0)
    throw new SelectionError('name at least one issue, Feature or milestone (M<nnn>)');
  return values.map((value): Target => {
    if (/^#?[1-9]\d*$/.test(value))
      return { kind: 'issue', number: Number(value.replace('#', '')) };
    if (/^M\d+(\.\d+)*$/i.test(value)) return { kind: 'milestone', key: value.toUpperCase() };
    throw new SelectionError(`${value} is no issue number and no milestone (M<nnn>)`);
  });
}

export type SelectGitHub = RequiresReader & {
  /** `owner/name`. */
  readonly repo: string;
  /** The open issues of the milestone `key` (`M001` also finds `M001 Topic (1.2.0)`), Features too; undefined: none. */
  milestoneIssues(key: string): Promise<TrackedIssue[] | undefined>;
  /** Why the issue, as the selection read it, has no valid ready mark; undefined when it has one. */
  readyReason(issue: TrackedIssue): Promise<string | undefined>;
  branchExists(name: string): Promise<boolean>;
  defaultBranch(): Promise<string>;
  /** A reader of a local copy: a round of the selection starts. */
  round?(): Promise<void>;
  /** The reader that reads GitHub, once this round has answered from a local copy. */
  live?(): SelectGitHub | undefined;
};

const isWork = (issue: TrackedIssue) => isKind(issue, 'pbi') || isKind(issue, 'bug');
const isFeature = (issue: TrackedIssue) => isKind(issue, 'feature');
const own = (issue: TrackedIssue, repo: string) => issue.repo.toLowerCase() === repo.toLowerCase();

/** The open PBIs and Bugs of the targets, each once, by number. A target that is none of the kinds throws. */
export async function selection(targets: Target[], github: SelectGitHub): Promise<TrackedIssue[]> {
  await github.round?.();
  const found = new Map<number, TrackedIssue>();
  const add = (issue: TrackedIssue) => {
    if (issue.state === 'open' && isWork(issue) && own(issue, github.repo))
      found.set(issue.number, issue);
  };
  const below = async (feature: TrackedIssue) => {
    for (const issue of await github.subIssues(feature)) add(issue);
  };
  for (const target of targets) {
    if (target.kind === 'milestone') {
      const issues = await github.milestoneIssues(target.key);
      if (!issues) throw new SelectionError(`no milestone ${target.key} in ${github.repo}`);
      for (const issue of issues) {
        add(issue);
        if (issue.state === 'open' && isFeature(issue)) await below(issue);
      }
      continue;
    }
    const issue = await github.issue({ repo: github.repo, number: target.number });
    if (!issue) throw new SelectionError(`no issue #${target.number} in ${github.repo}`);
    if (isFeature(issue)) await below(issue);
    else if (isWork(issue)) add(issue);
    else throw new SelectionError(`#${target.number} is no PBI, Bug or Feature`);
  }
  return [...found.values()].sort((a, b) => a.number - b.number);
}

/** Why the issue may not start yet; undefined: it starts. */
export async function holdReason(
  issue: TrackedIssue,
  github: SelectGitHub,
): Promise<string | undefined> {
  const label = holdLabel(issue.labels);
  if (label) return `label ${label}`;
  if (!hasReadyLabel(issue.labels)) return 'not ready';
  const ready = await github.readyReason(issue);
  if (ready) return ready;
  return waitReason(issue, github);
}

/** The base: `--base`, else `deliver.base`, else `release/next` when it exists, else the default branch. */
export async function resolveBase(
  flag: string | undefined,
  configured: string | undefined,
  github: Pick<SelectGitHub, 'branchExists' | 'defaultBranch'>,
): Promise<string> {
  if (flag) return flag;
  if (configured) return configured;
  if (await github.branchExists('release/next')) return 'release/next';
  return github.defaultBranch();
}

type RestIssue = {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  state: string;
  state_reason?: string | null;
  closed_at?: string | null;
  created_at?: string;
  labels: { name: string }[];
  milestone?: { title: string } | null;
  repository_url: string;
  pull_request?: unknown;
};

const tracked = (issue: RestIssue): TrackedIssue => ({
  repo: issue.repository_url.split('/repos/')[1] as string,
  number: issue.number,
  title: issue.title,
  url: issue.html_url,
  body: issue.body ?? '',
  labels: issue.labels.map((l) => l.name),
  state: issue.state === 'closed' ? 'closed' : 'open',
  ...(issue.state_reason && { stateReason: issue.state_reason }),
  ...(issue.closed_at && { closedAt: issue.closed_at }),
  ...(issue.created_at && { createdAt: issue.created_at }),
  ...(issue.milestone && { milestone: issue.milestone.title }),
});

type MarkComment = { id: number; body: string; authorAssociation: string; author?: string };

/** `readyReason` can take the comments from elsewhere; the permission of their authors is read with `gh`. */
type LiveSelectGitHub = SelectGitHub & {
  readyReason(
    issue: TrackedIssue,
    comments?: () => Promise<MarkComment[]>,
  ): Promise<string | undefined>;
};

/** The reads of the selection over `gh`, with the repeat rules of `ghCaller`. */
export function createSelectGitHub(options: GitHubOptions): LiveSelectGitHub {
  const { repo } = options;
  const gh = ghCaller(options);
  const api = async <T,>(route: string): Promise<T> => JSON.parse(await gh('api', route)) as T;
  const pages = async <T,>(route: string): Promise<T[]> =>
    (JSON.parse(await gh('api', route, '--paginate', '--slurp')) as T[][]).flat();
  /** `undefined` for HTTP 404 (and 410, a deleted issue). */
  const found = <T,>(route: string): Promise<T | undefined> =>
    api<T>(route).catch(missing(/HTTP (404|410)/));
  const access = new Map<string, boolean>();
  const mayWrite = async (login: string): Promise<boolean | undefined> => {
    const key = login.toLowerCase();
    if (access.has(key)) return access.get(key);
    const answer = await found<{ permission?: unknown }>(
      `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`,
    ).catch(() => undefined);
    if (typeof answer?.permission !== 'string') return undefined;
    const may = answer.permission === 'write' || answer.permission === 'admin';
    access.set(key, may);
    return may;
  };
  let defaultBranch: string | undefined;
  const commentsOf = async (nr: number): Promise<MarkComment[]> =>
    (
      await pages<{
        id: number;
        body: string | null;
        author_association: string;
        user?: { login?: string } | null;
      }>(`repos/${repo}/issues/${nr}/comments?per_page=100`)
    ).map((c) => ({
      id: c.id,
      body: c.body ?? '',
      authorAssociation: c.author_association,
      author: c.user?.login,
    }));

  return {
    repo,
    async issue(ref) {
      const issue = await found<RestIssue>(`repos/${ref.repo}/issues/${ref.number}`);
      return issue && !issue.pull_request ? tracked(issue) : undefined;
    },
    async parent(ref) {
      const issue = await found<RestIssue>(`repos/${ref.repo}/issues/${ref.number}/parent`);
      return issue && tracked(issue);
    },
    async subIssues(ref) {
      return (
        await pages<RestIssue>(`repos/${ref.repo}/issues/${ref.number}/sub_issues?per_page=100`)
      ).map(tracked);
    },
    async milestones(name) {
      return (
        await pages<{ title: string; state: string }>(
          `repos/${name}/milestones?state=all&per_page=100`,
        )
      ).map((m) => ({ title: m.title, closed: m.state === 'closed' }));
    },
    async hasTag(name, tag) {
      return !!(await found(`repos/${name}/git/ref/tags/${encodeURIComponent(tag)}`));
    },
    async mergeCommits(ref) {
      const [owner, name] = ref.repo.split('/');
      const answer = await gh(
        'api',
        'graphql',
        '-f',
        `query=${MERGE_COMMITS_QUERY}`,
        '-f',
        `owner=${owner}`,
        '-f',
        `name=${name}`,
        '-F',
        `number=${ref.number}`,
        '-f',
        `search=repo:${ref.repo} is:pr is:merged in:title ${ref.number}`,
      );
      return mergeCommitsOf(JSON.parse(answer), ref);
    },
    async latestReleaseTag(name) {
      return newestRelease(
        (await pages<{ name: string }>(`repos/${name}/tags?per_page=100`)).map((t) => t.name),
      );
    },
    async tagContains(name, tag, sha) {
      const compare = await found<{ status: string }>(
        `repos/${name}/compare/${encodeURIComponent(tag)}...${sha}?per_page=1`,
      );
      return compare?.status === 'behind' || compare?.status === 'identical';
    },
    async blockers(ref) {
      return (
        await pages<{
          number: number;
          state: string;
          state_reason?: string | null;
          repository_url: string;
        }>(`repos/${ref.repo}/issues/${ref.number}/dependencies/blocked_by?per_page=100`)
      ).map((b) => ({
        repo: b.repository_url.split('/repos/')[1] as string,
        number: b.number,
        state: b.state,
        ...(b.state_reason && { stateReason: b.state_reason }),
      }));
    },
    async milestoneIssues(key) {
      const milestone = (
        await pages<{ number: number; title: string }>(
          `repos/${repo}/milestones?state=all&per_page=100`,
        )
      ).find((m) => milestoneKey(m.title) === milestoneKey(key));
      if (!milestone) return undefined;
      return (
        await pages<RestIssue>(
          `repos/${repo}/issues?milestone=${milestone.number}&state=open&per_page=100`,
        )
      )
        .filter((issue) => !issue.pull_request)
        .map(tracked);
    },
    async readyReason(
      { number: nr, body, labels },
      read: () => Promise<MarkComment[]> = () => commentsOf(nr),
    ) {
      const comments = await read();
      // `verifyMark` asks synchronously: the permission of every author who could count is read first
      const logins = new Map<string, boolean | undefined>();
      for (const c of comments.filter(isMarkCandidate))
        if (!logins.has(c.author)) logins.set(c.author, await mayWrite(c.author));
      const refused = () => {
        throw new Error('the ready mark is only read here');
      };
      const verdict = verifyMark(
        {
          issue: () => ({ body, labels, comments }),
          addLabel: refused,
          removeLabel: refused,
          postComment: refused,
          editComment: refused,
          canWrite: (login) => logins.get(login),
        },
        nr,
      );
      if (verdict.result === 'pass') return undefined;
      return verdict.evidence?.recorded ? 'not ready: changed since its acceptance' : 'not ready';
    },
    async branchExists(name) {
      return !!(await found(`repos/${repo}/branches/${encodeURIComponent(name)}`));
    },
    async defaultBranch() {
      defaultBranch ??= (await api<{ default_branch: string }>(`repos/${repo}`)).default_branch;
      return defaultBranch;
    },
  };
}

/** The first pinax with all reads used here (GravionLabs/pinax #34, #37, #42, #44 and #46). */
export const MIN_PINAX = '0.14.0';
// the one refresh of a round is its first call: no read after it refreshes again (a stale mark still does)
const PINAX_MAX_AGE = '3600';

export type PinaxRun = (args: string[], env?: Record<string, string>) => Promise<string>;

/** Starts `pinax` without a shell; the error is the first line it wrote. */
export const pinaxRun =
  (file = 'pinax', timeout = GH_TIMEOUT_MS): PinaxRun =>
  (args, env) =>
    new Promise((resolve, reject) => {
      const options = { encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 } as const;
      execFile(
        file,
        args,
        { ...options, ...(env && { env: { ...process.env, ...env } }) },
        (error, stdout, stderr) => {
          if (!error) return resolve(stdout);
          const why = error.killed ? `timed out after ${timeout} ms` : stderr.trim().split('\n')[0];
          reject(new Error(why || error.message));
        },
      );
    });

/** Every call of the loop reads with the token of the GitHub App when there is one, as `ghCaller` does. */
const withToken =
  ({ app }: GitHubOptions, pinax: PinaxRun): PinaxRun =>
  async (args) => {
    const token = await app?.token();
    return pinax(args, token ? { GH_TOKEN: token } : undefined);
  };

/** The reader of the run: over pinax when `pinax --version` reports `MIN_PINAX` or newer, else over `gh`. */
export async function createSelect(
  options: GitHubOptions,
  pinax: PinaxRun = pinaxRun(),
  trusted: string[] = [],
): Promise<SelectGitHub> {
  let why: string;
  try {
    const answer = (await withToken(options, pinax)(['--version'])).trim();
    const version = /^pinax (\d+\.\d+\.\d+)/.exec(answer)?.[1];
    if (version && version.localeCompare(MIN_PINAX, 'en', { numeric: true }) >= 0)
      return createSelectPinax(options, pinax, trusted);
    why = `${version ?? 'an unknown version'} is older than ${MIN_PINAX}`;
  } catch (error) {
    why = (error as Error).message;
  }
  const round = async () => options.log?.(`pinax not used: ${why}`);
  return { ...createSelectGitHub(options), round };
}

type Link = { repo: string; number: number };
type Shown = {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  state_reason: string | null;
  milestone: string | null;
  labels: string[];
  created_at: string;
  closed_at: string | null;
  parent: Link | null;
  sub_issues: Link[];
  blocked_by: Link[];
  comments: { id: number; body: string; author_association: string; author: string | null }[];
};
type Listed = {
  number: number;
  state: 'open' | 'closed';
  state_reason: string | null;
  blocked_by: { issue: string; state: 'open' | 'closed' | null }[];
};

class PinaxError extends Error {}

/**
 * The reads from the local copy of pinax (#1886): the run's repository, and (#1889) every repository of its owner or of
 * `trusted` (`owner/name` or `owner/*`, lower case); all else over `gh`. After a failed `pinax` call the rest of the round
 * reads the run's repository with `gh`; a failed one of another repository is read with `gh` for the rest of the run.
 */
export function createSelectPinax(
  options: GitHubOptions,
  pinax: PinaxRun = pinaxRun(),
  trusted: string[] = [],
): SelectGitHub {
  const { repo, log } = options;
  const live = createSelectGitHub(options);
  const run = withToken(options, pinax);
  const owner = repo.split('/')[0] as string;
  const host = process.env.GH_HOST || 'github.com';
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const mine = (name: string) => same(name, repo);
  const ownerOf = (name: string) => name.split('/')[0]?.toLowerCase();
  // a link of pinax names the repository only for one of the owner of the repository shown
  const nameOf = (link: Link, from: string) =>
    link.repo.includes('/') ? link.repo : `${ownerOf(from)}/${link.repo}`;
  const trustedName = (name: string) =>
    ownerOf(name) === owner.toLowerCase() ||
    trusted.includes(name.toLowerCase()) ||
    trusted.includes(`${ownerOf(name)}/*`);
  /** Other repositories that failed once: `gh` for the rest of the run. */
  const gone = new Set<string>();
  const viaPinax = (name: string) =>
    !gone.has(name.toLowerCase()) && (mine(name) || trustedName(name));
  const fresh = () => ({
    down: false,
    logged: new Set<string>(),
    synced: new Map<string, Promise<void>>(),
    shows: new Map<string, Promise<Shown>>(),
    lists: new Map<string, Promise<Map<number, Listed>>>(),
  });
  let round = fresh();

  const fail = (error: PinaxError) => {
    if (!round.down) log?.(`pinax not used in this round: ${error.message}`);
    round.down = true;
  };
  const call = async <T,>(name: string, args: string[]): Promise<T> => {
    const target = ['--repo', process.env.GH_HOST ? `${host}/${name}` : name, '--json'];
    try {
      // the token of the app is installed for the run's repository only
      return JSON.parse(
        mine(name) ? await run([...args, ...target]) : await pinax([...args, ...target]),
      ) as T;
    } catch (error) {
      throw new PinaxError(`pinax ${args[0]}: ${(error as Error).message}`);
    }
  };
  /** The one refresh of another repository in a round, before its first read. */
  const refreshed = (name: string): Promise<void> | undefined => {
    if (mine(name)) return undefined;
    const key = name.toLowerCase();
    const sync = async () => {
      const done = await call<{ outcome?: string; rest_calls?: number; graphql_points?: number }>(
        name,
        ['refresh'],
      );
      if (done?.outcome && done.outcome !== 'incremental')
        log?.(
          `pinax: first sync of ${name} (rest_calls ${done.rest_calls}, graphql_points ${done.graphql_points})`,
        );
    };
    if (!round.synced.has(key)) round.synced.set(key, sync());
    return round.synced.get(key);
  };
  const query = async <T,>(name: string, ...args: string[]): Promise<T> => {
    await refreshed(name);
    const answer = await call<{ as_of: string | null; result?: T }>(name, [
      ...args,
      '--max-age',
      PINAX_MAX_AGE,
    ]);
    if (!answer?.result) throw new PinaxError(`pinax ${args[0]}: no result`);
    if (!round.logged.has(name.toLowerCase())) log?.(`pinax: ${name} as of ${answer.as_of}`);
    round.logged.add(name.toLowerCase());
    return answer.result;
  };
  /** `copy` from pinax; `instead` from GitHub once pinax failed (in this round, for the run's repository). */
  const read = async <T,>(
    name: string,
    copy: () => Promise<T>,
    instead: () => Promise<T>,
  ): Promise<T> => {
    if (viaPinax(name) && !(mine(name) && round.down))
      try {
        return await copy();
      } catch (error) {
        if (!(error instanceof PinaxError)) throw error;
        if (mine(name)) fail(error);
        else if (!gone.has(name.toLowerCase())) {
          gone.add(name.toLowerCase());
          log?.(`pinax not used for ${name}: ${error.message}`);
        }
      }
    return instead();
  };
  const show = (name: string, nr: number): Promise<Shown> => {
    const key = `${name.toLowerCase()}#${nr}`;
    const shown = round.shows.get(key) ?? query<Shown>(name, 'show', String(nr));
    round.shows.set(key, shown);
    return shown;
  };
  const trackedOf = (name: string, issue: Shown): TrackedIssue => ({
    repo: name,
    number: issue.number,
    title: issue.title,
    url: `https://${host}/${name}/issues/${issue.number}`,
    body: issue.body,
    labels: issue.labels,
    state: issue.state,
    ...(issue.state_reason && { stateReason: issue.state_reason }),
    ...(issue.closed_at && { closedAt: issue.closed_at }),
    createdAt: issue.created_at,
    ...(issue.milestone && { milestone: issue.milestone }),
  });
  /** A linked issue of the repository `from`: from pinax when its repository is read from there, else over `gh`. */
  const linked = (link: Link, from: string): Promise<TrackedIssue | undefined> => {
    const name = nameOf(link, from);
    return read(
      name,
      async () => trackedOf(name, await show(name, link.number)),
      () => live.issue({ repo: name, number: link.number }),
    );
  };
  const listed = (name: string) => {
    const key = name.toLowerCase();
    if (!round.lists.has(key))
      round.lists.set(
        key,
        query<Listed[]>(name, 'list', '--state', 'all').then(
          (issues) => new Map(issues.map((i) => [i.number, i])),
        ),
      );
    return round.lists.get(key) as Promise<Map<number, Listed>>;
  };
  const milestones = async (name: string) =>
    (await query<{ title: string; state: string }[]>(name, 'milestone')).map((m) => ({
      title: m.title,
      closed: m.state === 'closed',
    }));

  return {
    ...live,
    async round() {
      round = fresh();
      await call(repo, ['refresh']).catch(fail);
    },
    live: () => (round.logged.size > 0 ? live : undefined),
    issue: (ref) =>
      read(
        ref.repo,
        async () => trackedOf(ref.repo, await show(ref.repo, ref.number)),
        () => live.issue(ref),
      ),
    parent: (ref) =>
      read(
        ref.repo,
        async () => {
          const { parent } = await show(ref.repo, ref.number);
          return parent ? linked(parent, ref.repo) : undefined;
        },
        () => live.parent(ref),
      ),
    subIssues: (ref) =>
      read(
        ref.repo,
        async () => {
          const below: TrackedIssue[] = [];
          for (const link of (await show(ref.repo, ref.number)).sub_issues) {
            const issue = await linked(link, ref.repo);
            if (issue) below.push(issue);
          }
          return below;
        },
        () => live.subIssues(ref),
      ),
    blockers: (ref) =>
      read(
        ref.repo,
        async () => {
          const links = (await show(ref.repo, ref.number)).blocked_by;
          if (links.length === 0) return [];
          const all = await listed(ref.repo);
          const found = links.map((link) => {
            const name = nameOf(link, ref.repo);
            const id = `${name}#${link.number}`.toLowerCase();
            const known = same(name, ref.repo) ? all.get(link.number) : undefined;
            const state = same(name, ref.repo)
              ? known?.state
              : all.get(ref.number)?.blocked_by.find((b) => b.issue.toLowerCase() === id)?.state;
            return { repo: name, number: link.number, state, reason: known?.state_reason };
          });
          // unknown, or closed without saying why: GitHub knows
          if (found.some((b) => !b.state || (b.state === 'closed' && !b.reason)))
            return live.blockers(ref);
          return found.map(({ repo: name, number, state, reason }) => ({
            repo: name,
            number,
            state: state as string,
            ...(reason && { stateReason: reason }),
          }));
        },
        () => live.blockers(ref),
      ),
    milestones: (name) =>
      read(
        name,
        () => milestones(name),
        () => live.milestones(name),
      ),
    milestoneIssues: (key) =>
      read(
        repo,
        async () => {
          // by its title: an unknown milestone is none here, not a failed call
          const found = (await milestones(repo)).find(
            (m) => milestoneKey(m.title) === milestoneKey(key),
          );
          if (!found) return undefined;
          const { issues } = await query<{ issues: { number: number; state: string }[] }>(
            repo,
            'milestone',
            found.title,
          );
          const open: TrackedIssue[] = [];
          for (const issue of issues)
            if (issue.state === 'open') open.push(trackedOf(repo, await show(repo, issue.number)));
          return open;
        },
        () => live.milestoneIssues(key),
      ),
    readyReason: (issue) =>
      read(
        repo,
        async () => {
          const comments = (await show(repo, issue.number)).comments.map((c) => ({
            id: c.id,
            body: c.body,
            authorAssociation: c.author_association,
            author: c.author ?? undefined,
          }));
          return live.readyReason(issue, async () => comments);
        },
        () => live.readyReason(issue),
      ),
  };
}
