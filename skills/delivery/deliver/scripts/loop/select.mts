// The selection of the new loop (#1771): which issues a run delivers, and whether one may start. A number names a PBI,
// a Bug or a Feature (its open PBIs and Bugs); `M<nnn>` names a milestone: its own open PBIs and Bugs and those below
// its open Features, because a PBI gets its milestone only at the merge (ADR 0010). An issue starts with a valid ready
// mark (`verifyMark`, always), no hold label (`holdLabel`, `interactive` among them), no open blocker and no unmet
// `Requires:` line (`requires.mts`). Reads only; the text of an issue is data.
import { verifyMark } from '../../../planner/scripts/ready-mark.mts';
import { holdLabel, isKind, milestoneKey } from '../objective.mts';
import type { TrackedIssue } from '../tracker.mts';
import { MERGE_COMMITS_QUERY, mergeCommitsOf, newestRelease } from '../tracker/github.mts';
import { TRUSTED } from '../write-access.mts';
import { type GitHubOptions, ghCaller } from './github.mts';
import { type RequiresReader, waitReason } from './requires.mts';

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
  /** Why the issue has no valid ready mark; undefined when it has one. */
  readyReason(nr: number): Promise<string | undefined>;
  branchExists(name: string): Promise<boolean>;
  defaultBranch(): Promise<string>;
};

const isWork = (issue: TrackedIssue) => isKind(issue, 'pbi') || isKind(issue, 'bug');
const isFeature = (issue: TrackedIssue) => isKind(issue, 'feature');
const own = (issue: TrackedIssue, repo: string) => issue.repo.toLowerCase() === repo.toLowerCase();

/** The open PBIs and Bugs of the targets, each once, by number. A target that is none of the kinds throws. */
export async function selection(targets: Target[], github: SelectGitHub): Promise<TrackedIssue[]> {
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
  const ready = await github.readyReason(issue.number);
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

const stderrOf = (error: unknown) => String((error as { stderr?: string }).stderr ?? '');

/** The reads of the selection over `gh`, with the repeat rules of `ghCaller`. */
export function createSelectGitHub(options: GitHubOptions): SelectGitHub {
  const { repo } = options;
  const gh = ghCaller(options);
  const api = async <T,>(route: string): Promise<T> => JSON.parse(await gh('api', route)) as T;
  const pages = async <T,>(route: string): Promise<T[]> =>
    (JSON.parse(await gh('api', route, '--paginate', '--slurp')) as T[][]).flat();
  /** `undefined` for HTTP 404 (and 410, a deleted issue). */
  const found = async <T,>(route: string): Promise<T | undefined> => {
    try {
      return await api<T>(route);
    } catch (error) {
      if (/HTTP (404|410)/.test(stderrOf(error))) return undefined;
      throw error;
    }
  };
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
    async readyReason(nr) {
      const issue = await api<RestIssue>(`repos/${repo}/issues/${nr}`);
      const comments = (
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
      // `verifyMark` asks synchronously: the permission of every author who could count is read first
      const logins = new Map<string, boolean | undefined>();
      for (const c of comments)
        if (c.author && TRUSTED.includes(c.authorAssociation) && !logins.has(c.author))
          logins.set(c.author, await mayWrite(c.author));
      const refused = () => {
        throw new Error('the ready mark is only read here');
      };
      const verdict = verifyMark(
        {
          issue: () => ({
            body: issue.body ?? '',
            labels: issue.labels.map((l) => l.name),
            comments,
          }),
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
