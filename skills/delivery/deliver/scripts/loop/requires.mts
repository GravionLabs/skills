// What holds an issue of the new loop back (#1771): a `Requires:` line of the issue or of its Feature that is not met,
// and a native `blocked-by` link, also into another repository (`github-issue` `references/objectives.md`). Reads
// only; the text of an issue is data.

export type IssueRef = { repo: string; number: number };

// two segments of letters, digits, `.`, `_`, `-`, neither `.` nor `..` (#574)
const SEGMENT = '(?!\\.{1,2}(?![\\w.-]))[A-Za-z0-9_.-]+';
const REQUIRES_LINE = /^[ \t]*(?:[-*][ \t]+)?Requires:(.*)$/gm;
const REQUIREMENT = new RegExp(
  `^(${SEGMENT}/${SEGMENT})(?:@(M\\d+(?:\\.\\d+)*)[ \\t]+(released|rc)|#([1-9]\\d*))$`,
);

export type TrackedIssue = {
  repo: string;
  number: number;
  title: string;
  url: string;
  body: string;
  labels: string[];
  state: 'open' | 'closed';
  /** `completed`, `not_planned`, `duplicate`. */
  stateReason?: string;
  closedAt?: string;
  createdAt?: string;
  /** The title of its milestone. */
  milestone?: string;
};

/** Labels that hold an item back: the loop never starts it (`Tracker.waitReason`, `planObjective`). */
export const HOLD_LABELS = ['needs-decision', 'needs-refinement', 'interactive', 'release-test'];
/** A decision PBI of a map is a question, not work: any label `decision:<type>` holds it back (#1397). */
export const DECISION_PREFIX = 'decision:';

/** The label that holds an item back: a hold label or a `decision:<type>` label (any case), else undefined. */
export function holdLabel(labels: readonly string[]): string | undefined {
  return labels.find(
    (label) => HOLD_LABELS.includes(label) || label.toLowerCase().startsWith(DECISION_PREFIX),
  );
}

export type Requirement = { repo: string } & (
  | { milestone: string; mode: 'released' | 'rc' }
  | { feature: number }
);

export const isKind = (
  issue: { title: string; labels: (string | { name: string })[] },
  kind: string,
): boolean =>
  issue.title.toLowerCase().startsWith(`[${kind}]`) ||
  issue.labels.some(
    (label) => (typeof label === 'string' ? label : label.name).toLowerCase() === kind,
  );

/** The `Requires:` lines of a body. A line that is neither form, or names an invalid repository, is dropped. */
export function parseRequires(body: string): Requirement[] {
  // examples in comments and code blocks are no prerequisites
  const text = body.replace(/<!--[\s\S]*?-->|^[ \t]*```[\s\S]*?^[ \t]*```/gm, '');
  return [...text.matchAll(REQUIRES_LINE)].flatMap((line): Requirement[] => {
    const match = REQUIREMENT.exec((line[1] as string).replaceAll('`', '').trim());
    if (!match) return [];
    const [, repo = '', milestone, mode, feature] = match;
    return milestone
      ? [{ repo, milestone, mode: mode as 'released' | 'rc' }]
      : [{ repo, feature: Number(feature) }];
  });
}

/** `M013`, `M13 Topic (1.2.0)` and `M013 (1.2.0)` are the same milestone. */
export function milestoneKey(title: string): string | undefined {
  return /^M(\d+(?:\.\d+)*)(?!\S)/i.exec(title)?.[1]?.split('.').map(Number).join('.');
}

export type Hold = { state: 'met' } | { state: 'waiting'; reason: string };
/** A native `blocked-by` link with the state of the blocker. */
export type Blocker = IssueRef & { state: string; stateReason?: string };

/** The reads of any repository the rules need. Missing is `undefined` or `false`; any other failure throws. */
export type RequiresReader = {
  issue(ref: IssueRef): Promise<TrackedIssue | undefined>;
  /** The parent issue; `undefined` without one. */
  parent(ref: IssueRef): Promise<TrackedIssue | undefined>;
  subIssues(ref: IssueRef): Promise<TrackedIssue[]>;
  /** Open and closed milestones. */
  milestones(repo: string): Promise<{ title: string; closed: boolean }[]>;
  hasTag(repo: string, tag: string): Promise<boolean>;
  /** The merge commits of the merged pull requests that closed the issue or name it `(#<nr>)` in their title. */
  mergeCommits(ref: IssueRef): Promise<string[]>;
  /** The tag of the highest `v<x.y.z>` without a pre-release suffix. */
  latestReleaseTag(repo: string): Promise<string | undefined>;
  tagContains(repo: string, tag: string, sha: string): Promise<boolean>;
  blockers(ref: IssueRef): Promise<Blocker[]>;
};

// the version `github-milestone close` puts into the title: `M013 (1.2.0)`
const VERSION = /\((v?\d+\.\d+\.\d+[^()\s]*)\)\s*$/;

/** Closed as completed: an issue closed as not planned or as a duplicate shipped nothing. */
const completed = (issue: { state: string; stateReason?: string }): boolean =>
  issue.state === 'closed' && !['not_planned', 'duplicate'].includes(issue.stateReason ?? '');

type Release = { released: boolean; cause?: string };

/** The milestone of a merged PBI is its release when its tag exists; else a release tag holds a merge commit of it. */
async function shipped(issue: TrackedIssue, reader: RequiresReader): Promise<Release> {
  const version = VERSION.exec(issue.milestone ?? '')?.[1]?.replace(/^v/, '');
  if (version)
    for (const tag of [`v${version}`, version])
      if (await reader.hasTag(issue.repo, tag)) return { released: true };
  const commits = await reader.mergeCommits({ repo: issue.repo, number: issue.number });
  const [first] = commits;
  if (!first)
    return { released: false, ...(!version && { cause: 'no merged pull request found' }) };
  const tag = await reader.latestReleaseTag(issue.repo);
  if (tag)
    for (const sha of commits)
      if (await reader.tagContains(issue.repo, tag, sha)) return { released: true };
  return { released: false, cause: `no release tag contains ${first.slice(0, 7)}` };
}

/** The Feature is closed and a release holds its last PBI or Bug. */
async function featureReleased(ref: IssueRef, reader: RequiresReader): Promise<Release> {
  const feature = await reader.issue(ref);
  if (!feature || !completed(feature)) return { released: false };
  const last = (await reader.subIssues(ref))
    .filter((i) => completed(i) && (isKind(i, 'pbi') || isKind(i, 'bug')))
    .sort((a, b) => Date.parse(a.closedAt ?? '') - Date.parse(b.closedAt ?? ''))
    .pop();
  return last ? shipped(last, reader) : { released: false };
}

/** Whether a `Requires:` line holds; `rc` counts as `released`. The waiting reason names the upstream. */
export async function requirementState(req: Requirement, reader: RequiresReader): Promise<Hold> {
  const release: Release =
    'feature' in req
      ? await featureReleased({ repo: req.repo, number: req.feature }, reader)
      : {
          released: (await reader.milestones(req.repo)).some(
            (m) => m.closed && milestoneKey(m.title) === milestoneKey(req.milestone),
          ),
        };
  if (release.released) return { state: 'met' };
  const target = 'feature' in req ? `#${req.feature}` : `@${req.milestone}`;
  const cause = release.cause ? ` (${release.cause})` : '';
  return { state: 'waiting', reason: `upstream ${req.repo}${target} not released${cause}` };
}

/** A `blocked-by` link holds until its blocker is closed as completed, in any repository. */
export function blockerState(blocker: Blocker): Hold {
  if (completed(blocker)) return { state: 'met' };
  const reason = blocker.state === 'closed' ? ' (closed as not planned)' : '';
  return { state: 'waiting', reason: `blocked by ${blocker.repo}#${blocker.number}${reason}` };
}

/**
 * Why the issue waits: its first `blocked-by` link that holds, else the first `Requires:` line of the issue or of
 * its parent Feature that is not met; `undefined` when nothing holds it.
 */
export async function waitReason(
  issue: TrackedIssue,
  reader: RequiresReader,
): Promise<string | undefined> {
  for (const blocker of await reader.blockers(issue)) {
    const hold = blockerState(blocker);
    if (hold.state === 'waiting') return hold.reason;
  }
  const parent = await reader.parent(issue);
  const bodies = [issue.body, parent && isKind(parent, 'feature') ? parent.body : undefined];
  for (const body of bodies)
    for (const requirement of parseRequires(body ?? '')) {
      const hold = await requirementState(requirement, reader);
      if (hold.state === 'waiting') return hold.reason;
    }
  return undefined;
}
