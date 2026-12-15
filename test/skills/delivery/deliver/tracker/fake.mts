// A tracker for the tests of the deliver loop: the scenario comes from $FAKE_DIR/scenario.json, the
// pull request of an item exists once the fake harness wrote $FAKE_DIR/pr-<id>, and every merge is
// appended to $FAKE_DIR/calls.jsonl. The loop loads it through DELIVER_TRACKER_DIR.
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  BaseState,
  Gate,
  Item,
  Leaf,
  ObjectiveReader,
  PublishState,
  Pull,
  RemovalCause,
  Subject,
  Tracker,
  TrackedIssue,
  TrackerContext,
} from '../../../../../skills/delivery/deliver/scripts/tracker.mts';
import {
  holdLabel,
  blockReason,
  blockerState,
  isKind,
  objectiveLeaves,
  parseObjective,
} from '../../../../../skills/delivery/deliver/scripts/objective.mts';
import type { Executor } from '../../../../../skills/delivery/deliver/scripts/handover.mts';
import { type Verdict, markBody } from '../../../../../skills/delivery/deliver/scripts/review.mts';
import { reviewMarks } from '../../../../../skills/delivery/deliver/scripts/tracker/github.mts';

/** The login of the loop on the fake tracker. */
export const FAKE_LOGIN = 'deliver-bot';

/** An issue of `repositories`. `subIssues`: numbers of the same repository or `owner/repo#n`. */
export type FakeIssue = Partial<Omit<TrackedIssue, 'repo' | 'url'>> & {
  number: number;
  title: string;
  subIssues?: (number | string)[];
  /** Native `blocked-by` links: numbers of the same repository or `owner/repo#n`. */
  blockedBy?: (number | string)[];
  /** Not an item of a unit before the item of this number is closed: an issue added during the run. */
  addedAfter?: number;
  /** The ready mark with `requireReady`: `marked` verifies, `changed` has a marker of another body hash; unset: none. */
  ready?: 'marked' | 'changed';
};

export type Scenario = {
  /** `blockedBy`: ids of items, or `owner/repo#n` of an issue of `repositories`. */
  items: {
    id: number;
    title: string;
    body?: string;
    blockedBy?: (number | string)[];
    feature?: number;
    /** Labels of the item beside `pbi`: an `agent:*` stage an earlier run left. */
    labels?: string[];
    /** Comments of the issue, as `issueMark` reads them (the ready mark, #1370). */
    comments?: { body: string; authorAssociation: string; author?: string }[];
  }[];
  /** By `owner/repo`: what `readObjective` reads. A release is its milestone and its tag. */
  repositories?: Record<
    string,
    {
      issues?: FakeIssue[];
      milestones?: { title: string; closed: boolean }[];
      tags?: string[];
      /** Commits of each tag, by tag name. */
      tagCommits?: Record<string, string[]>;
      /** The merge commits of the merged pull requests of an issue, by issue number. */
      merges?: Record<number, string[]>;
      /** The token cannot read the children and links of its issues: those reads throw. */
      unreadable?: boolean;
    }
  >;
  /** One entry per gate() call, the last one repeats. `throw` is a failing tracker call. */
  gates?: (Gate | 'throw')[];
  /** The heads of a pull request that conflict with the base: gate() says `conflict` while it is at one of them. */
  conflictHeads?: string[];
  /**
   * The base has a merge queue: merge() adds the pull request (`queued-<pull>` holds the commit), then each gate() call
   * of a caller that added it takes one entry, the last one repeats. `merged`: the queue merged it; `removed` takes it out.
   */
  queue?: ('queued' | 'merged' | { removed: string; cause?: RemovalCause })[];
  /** The red checks of the merge group (default none); `throw`: they cannot be read. */
  queueRed?: { name: string; log: string }[] | 'throw';
  /** Shared: `conflict-<pull>` names a head that conflicts (written by a test, removed by a repair that clears it). */
  files?: string[];
  /** The changed files from the second read on: a push after the session ended. */
  filesLater?: string[];
  /** The first this many reads of the changed files fail. */
  filesFailures?: number;
  /** `.agents/config.json` by commit, as the guard gate reads it (missing: no such file; `throw`: a failing read). */
  projectConfig?: { base?: string; head?: string } | 'throw';
  /** The base branch of `pullRequest()`, one entry per call, the last one repeats: a retarget while a gate runs. */
  pullBases?: string[];
  /** Every closeIssue() call throws, as a tracker that refuses the write. */
  closeFails?: boolean;
  /** false: `mergedPullOf` does not name a pull request merged during the run (`merges.jsonl`); a real tracker does. */
  recordsMerges?: boolean;
  /** Every merge() call throws this message, as a tracker that refuses the merge. */
  mergeRefused?: string;
  /** The diff of every pull request (default: the `files`, one line each); `throw`: it cannot be read. */
  diff?: { path: string; previousPath?: string; lines: number; characters?: number }[] | 'throw';
  /** The head of the pull request from this compareRefs() call on (1-based): a push while the guard reads. */
  pushedAtCompare?: number;
  /** `package.json` contents by commit: `base` is the merge base, `head` the commit that is judged (missing: no such file). */
  packageJson?: { base?: string; head?: string };
  /** The same for `Cargo.toml`. */
  cargoToml?: { base?: string; head?: string };
  /** The same for `pnpm-workspace.yaml`. */
  pnpmWorkspace?: { base?: string; head?: string };
  /** The same for `pyproject.toml`. */
  pyproject?: { base?: string; head?: string };
  /** The same for `go.mod`. */
  goMod?: { base?: string; head?: string };
  /** The same for `Directory.Packages.props`. */
  packagesProps?: { base?: string; head?: string };
  /** `'throw'`: the read fails (HTTP 502). */
  required?: string[] | 'throw';
  /** The risk level of `## Risk` by issue (`none`: no section); a list: the first one before a session wrote the body. */
  risks?: Record<number, string | string[]>;
  needsDecision?: boolean;
  /** Every gate() call blocks this long, as a slow call of a real tracker does. */
  gateBlockMs?: number;
  /** Every gate() call sends the stop request (SIGINT) to the loop from inside the call, as a Ctrl-C during a slow call. */
  stopInGate?: boolean;
  /** Every changedFiles() call sends the stop request, as stopInGate does for gate(). */
  stopInChangedFiles?: boolean;
  /** A merged item stays listed (and keeps blocking) for this many items() calls, as a tracker that closes late. */
  closeAfterCalls?: number;
  /** Blockers that are no item of the scenario close once waitReason() was called this many times. */
  closeBlockersAfterWaitReasons?: number;
  /** Open release-test issues of the milestone. */
  releaseTests?: number[];
  /** Commits of the base branch beyond the default branch, default 1. */
  releaseCommits?: number;
  /** The checks red on several pull requests with unrelated diffs. */
  sharedRed?: { name: string; url: string; pulls: number[] }[];
  /** Open pull requests into the base branch that are not of the milestone. */
  foreignPulls?: { id: number; title: string; url: string; branch: string }[];
  /** Pull requests by item with a commit of another author (`loopPulls`). */
  foreignCommits?: number[];
  /** The kind of the hand-over comment by item (`loopPulls`), e.g. `protected-paths`. */
  handedOver?: Record<number, string>;
  /** One entry per baseState() call, the last one repeats. `throw` is a failing tracker call. */
  base?: ('green' | 'pending' | 'red' | 'unknown' | 'throw')[];
  /** Items whose pull request is already merged before the loop starts the item. */
  mergedBefore?: number[];
  /**
   * The comments on a pull request by its number, read as the GitHub tracker reads them (`reviewMarks`): only an
   * unedited comment of `FAKE_LOGIN` counts. `edited` sets `updated_at` after `created_at`.
   */
  pullComments?: Record<string, { login: string; body: string; edited?: boolean }[]>;
  /** Items whose pull request is merged by someone else while their session runs. */
  mergedDuring?: number[];
  /** The publish state of the default branch (default none). */
  publish?: PublishState;
  /** An open release pull request exists before the run. */
  openReleasePull?: boolean;
  /** The milestone has a Feature (default true). */
  retroFeature?: boolean;
  /** The parent Feature by item id. */
  features?: Record<number, { title: string; body: string }>;
  /** The reads of a parent Feature that throw, counted from 1. */
  featureReadsFail?: number[];
  /** Items that have a second open pull request once their first one exists. */
  twoPulls?: number[];
  /** Repositories whose release pull request is merged and tagged at once: its milestone closes (`released.jsonl`). */
  releaseOnPull?: string[];
  /**
   * State shared by every tracker of $FAKE_DIR, as a real tracker keeps it (the gate CLIs load one each): the gate()
   * calls count across them, a merge of one is seen by the others (`merges.jsonl`), and `head-<pull>` holds the head
   * of a pull request (a push), else `abc123`.
   */
  shared?: boolean;
};

export function create({
  selection,
  repo: named,
  base,
  requireReady,
  ignoreBlockers,
  skippedWaits = new Set<string>(),
  log,
}: TrackerContext): Tracker {
  const dir = String(process.env.FAKE_DIR);
  // a unit of an Objective run names its repository: its items come from `repositories`
  // FAKE_REPO: the repository of the checkout, for a loop test whose Objective lives in a repository of its own
  const repo = named ?? process.env.FAKE_REPO ?? 'fake/repo';
  if (named)
    appendFileSync(path.join(dir, 'units.jsonl'), `${JSON.stringify({ repo, selection })}\n`);
  // a gate loads a tracker without a selection: it names none
  else if (Object.values(selection).some((value) => value !== undefined))
    writeFileSync(path.join(dir, 'selection.json'), JSON.stringify(selection));
  // like the GitHub tracker: the Bug of a red base is one of the items from its filing until it is merged
  let baseBug: Item | undefined;
  const scenario: Scenario = JSON.parse(readFileSync(path.join(dir, 'scenario.json'), 'utf8'));
  if (base) writeFileSync(path.join(dir, 'pull-base'), base);
  const record = (call: Record<string, unknown>) =>
    appendFileSync(path.join(dir, 'calls.jsonl'), `${JSON.stringify(call)}\n`);
  const merged = new Set<number>();
  const closed = new Set<number>();
  let waitReasonCalls = 0;
  // a second run of an Objective on the same $FAKE_DIR: what an earlier run merged stays closed, and the stages it
  // wrote are the labels of the items
  const earlier = (file: string): Record<string, unknown>[] =>
    existsSync(path.join(dir, file))
      ? readFileSync(path.join(dir, file), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .filter((line) => named !== undefined && line.repo === named)
      : [];
  for (const call of earlier('calls.jsonl'))
    if (call.call === 'merge') {
      merged.add(Number(call.pull) - 100);
      closed.add(Number(call.pull) - 100);
    }
  const stageLabels = (id: number): string[] => {
    const stage = earlier('stages.jsonl')
      .filter((line) => line.id === id)
      .at(-1)?.stage;
    return stage ? [`agent:${stage}`] : [];
  };
  const listedCalls = new Map<number, number>();
  let gateCalls = 0;
  let fileReads = 0;
  let compareCalls = 0;
  let baseCalls = 0;
  let pullReads = 0;
  const itemOf = (pull: Pull) => pull.id - 100;
  const headFile = (id: number) => path.join(dir, `head-${id}`);
  const pushed = (id: number): string | undefined =>
    scenario.shared && existsSync(headFile(id))
      ? readFileSync(headFile(id), 'utf8').trim()
      : undefined;
  const mergedElsewhere = (pull: Pull) =>
    Boolean(scenario.shared) &&
    readLines(path.join(dir, 'merges.jsonl')).some((line) => line.pull === pull.id);
  /** The calls before this one, counted over every tracker of $FAKE_DIR when `shared`. */
  const countCall = (name: string, own: () => number): number => {
    if (!scenario.shared) return own();
    const file = path.join(dir, name);
    const calls = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
    writeFileSync(file, String(calls + 1));
    return calls;
  };
  const countGate = () => countCall('gate-calls', () => gateCalls++);

  let ownQueueReads = 0;
  const queueReads = () => countCall('queue-reads', () => ownQueueReads++);
  const mergeNow = (pull: Pull, head: string) => {
    // what a merge depends on beside the commit: the base branch of the tracker (method, required checks) and the title
    appendFileSync(
      path.join(dir, 'merges.jsonl'),
      `${JSON.stringify({ pull: pull.id, head, base, title: pull.title })}\n`,
    );
    merged.add(itemOf(pull));
  };

  const repository = (name: string) => scenario.repositories?.[name];
  const readLines = (file: string): Record<string, unknown>[] =>
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  const refOf = (repo: string, value: number | string) =>
    typeof value === 'number' ? { repo, number: value } : parseObjective(value);
  const tracked = (repo: string, issue: FakeIssue): TrackedIssue => {
    const { subIssues: _, ...fields } = issue;
    return {
      body: '',
      labels: [],
      state: 'open',
      ...fields,
      repo,
      url: `https://example.test/${repo}/issues/${issue.number}`,
    };
  };
  /** An item of a run of one repository without `repositories`: the step script reads it as an issue. */
  const ofItems = (ref: { repo: string; number: number }): FakeIssue | undefined => {
    if (ref.repo !== 'fake/repo' || repository(ref.repo)) return undefined;
    const item =
      scenario.items.find((i) => i.id === ref.number) ??
      (baseBug?.id === ref.number ? baseBug : undefined);
    return (
      item && {
        number: item.id,
        title: item.title,
        body: item.body ?? 'body of the issue',
        labels: ['pbi', ...(item.labels ?? [])],
      }
    );
  };
  const reader: ObjectiveReader = {
    issue(ref) {
      const issue =
        repository(ref.repo)?.issues?.find((i) => i.number === ref.number) ?? ofItems(ref);
      return issue && tracked(ref.repo, issue);
    },
    parent(ref) {
      for (const [repo, { issues = [] }] of Object.entries(scenario.repositories ?? {})) {
        const parent = issues.find((i) =>
          i.subIssues?.some((value) => {
            const child = refOf(repo, value);
            return child.repo === ref.repo && child.number === ref.number;
          }),
        );
        if (parent) return tracked(repo, parent);
      }
      return undefined;
    },
    openObjectives: (owner) =>
      Object.entries(scenario.repositories ?? {}).flatMap(([name, { issues = [] }]) =>
        name.toLowerCase().startsWith(`${owner.toLowerCase()}/`)
          ? issues
              .filter(
                (i) => (i.state ?? 'open') === 'open' && isKind(tracked(name, i), 'objective'),
              )
              .map((i) => tracked(name, i))
          : [],
      ),
    subIssues(ref) {
      if (repository(ref.repo)?.unreadable) throw new Error(`${ref.repo}: HTTP 404`);
      const issue = repository(ref.repo)?.issues?.find((i) => i.number === ref.number);
      return (issue?.subIssues ?? []).flatMap(
        (value) => reader.issue(refOf(ref.repo, value)) ?? [],
      );
    },
    milestones: (name) =>
      (repository(name)?.milestones ?? []).map((m) => ({
        ...m,
        closed:
          m.closed ||
          readLines(path.join(dir, 'released.jsonl')).some(
            (r) => r.repo === name && r.milestone === m.title,
          ),
      })),
    hasTag: (repo, tag) => repository(repo)?.tags?.includes(tag) ?? false,
    mergeCommits: (ref) => repository(ref.repo)?.merges?.[ref.number] ?? [],
    latestReleaseTag: (repo) =>
      (repository(repo)?.tags ?? [])
        .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0],
    tagContains: (repo, tag, sha) => repository(repo)?.tagCommits?.[tag]?.includes(sha) ?? false,
    blockers(ref) {
      const issue = repository(ref.repo)?.issues?.find((i) => i.number === ref.number);
      return (issue?.blockedBy ?? []).map((value) => {
        const blocker = refOf(ref.repo, value);
        const read = reader.issue(blocker);
        return {
          ...blocker,
          state: read?.state ?? 'open',
          ...(read?.stateReason && { stateReason: read.stateReason }),
        };
      });
    },
    ...(requireReady && {
      readyReason(ref: { repo: string; number: number }) {
        // the Bug of a red base of this run needs no ready mark (#1616)
        if (baseBug?.id === ref.number) return undefined;
        const mark = repository(ref.repo)?.issues?.find((i) => i.number === ref.number)?.ready;
        if (mark === 'marked') return undefined;
        return mark === 'changed' ? 'not ready: changed since its acceptance' : 'not ready';
      },
    }),
  };

  const isWork = (issue: FakeIssue) =>
    (issue.state ?? 'open') === 'open' &&
    (issue.labels ?? []).some((label) => label === 'pbi' || label === 'bug');
  /** The open PBIs and Bugs of the unit: in its milestone or below its Feature (or the open Features of its milestone). */
  const unitIssues = (of = selection): FakeIssue[] => {
    const issues = repository(repo)?.issues ?? [];
    const below = (feature: FakeIssue) =>
      (feature.subIssues ?? []).flatMap((value) =>
        typeof value === 'number' ? issues.filter((i) => i.number === value) : [],
      );
    const features = of.feature
      ? issues.filter((i) => i.number === Number(of.feature))
      : issues.filter(
          (i) =>
            i.milestone === of.milestone &&
            i.title.startsWith('[Feature]') &&
            (i.state ?? 'open') === 'open' &&
            !(of.skipDeferred && i.labels?.includes('deferred')),
        );
    const direct = of.feature ? [] : issues.filter((i) => i.milestone === of.milestone);
    const found = new Map<number, FakeIssue>();
    for (const issue of [...direct, ...features.flatMap(below)])
      if (isWork(issue) && (issue.addedAfter === undefined || closed.has(issue.addedAfter)))
        found.set(issue.number, issue);
    return [...found.values()].sort((a, b) => a.number - b.number);
  };
  const listed = (): Scenario['items'] =>
    named
      ? unitIssues().map((i) => ({ id: i.number, title: i.title, body: i.body }))
      : scenario.items;

  const leafOf = (issue: Omit<FakeIssue, 'subIssues'>, held?: string): Leaf => ({
    id: issue.number,
    title: issue.title,
    url: `https://example.test/issues/${issue.number}`,
    labels: issue.labels ?? [],
    body: issue.body ?? '',
    ...(held && { held }),
  });
  /** `ref`: a milestone of the repository, or the number of a Feature, Epic or Objective of it. */
  const leaves = (ref: string): Leaf[] | undefined => {
    const number = /^#?([1-9]\d*)$/.exec(ref)?.[1];
    if (!number)
      return repository(repo)?.milestones?.some((m) => m.title === ref)
        ? unitIssues({ milestone: ref }).map((i) => leafOf(i))
        : undefined;
    const issue = reader.issue({ repo, number: Number(number) });
    if (!issue) return undefined;
    if (isKind(issue, 'feature')) return unitIssues({ feature: number }).map((i) => leafOf(i));
    if (!isKind(issue, 'epic') && !isKind(issue, 'objective')) return undefined;
    return objectiveLeaves(`${repo}#${number}`, reader).map(({ issue: leaf, held }) => ({
      ...leafOf(leaf, held),
      repo: leaf.repo,
    }));
  };

  /** As the GitHub tracker: with `--ignore-blockers` a wait is warned about once and skipped. */
  const skip = (number: number, reason: string | undefined): string | undefined => {
    if (!ignoreBlockers || !reason) return reason;
    const warning = `warning: ${repo}#${number} ${reason}, run anyway`;
    if (!skippedWaits.has(warning)) log?.(warning);
    skippedWaits.add(warning);
    return undefined;
  };

  return {
    name: 'fake',
    repo,
    ...reader,
    subject: (): Subject => ({ kind: 'fake.repository', id: repo, title: repo }),
    items: (): Item[] => {
      for (const id of merged) {
        const calls = (listedCalls.get(id) ?? 0) + 1;
        listedCalls.set(id, calls);
        if (calls > (scenario.closeAfterCalls ?? 0)) closed.add(id);
      }
      return listed()
        .filter((item) => !closed.has(item.id))
        .map((item) => ({
          id: item.id,
          title: item.title,
          url: `https://example.test/issues/${item.id}`,
          labels: ['pbi', ...(item.labels ?? []), ...stageLabels(item.id)],
          body: item.body ?? 'body of the issue',
          ...(item.feature && { feature: item.feature }),
        }))
        .concat(baseBug && !closed.has(baseBug.id) ? [baseBug] : []);
    },
    leaves,
    itemSubject: (item: Item): Subject => ({
      kind: 'fake.issue',
      id: `fake/repo#${item.id}`,
      title: `#${item.id} ${item.title}`,
      url: item.url,
    }),
    waitReason(item: Item): string | undefined {
      // a leaf of a tree is judged by its labels and the blockers of its issue
      const own = repository(item.repo ?? repo)?.issues?.find((i) => i.number === item.id);
      if (!named && own && !scenario.items.some((i) => i.id === item.id)) {
        const held = holdLabel(item.labels);
        const blocked = { repo: item.repo ?? repo, number: item.id };
        return (
          held ??
          skip(item.id, blockReason(blocked, reader.blockers(blocked), reader)) ??
          reader.readyReason?.(blocked)
        );
      }
      const ownHold = holdLabel(scenario.items.find((i) => i.id === item.id)?.labels ?? []);
      if (ownHold) return ownHold;
      waitReasonCalls += 1;
      const outside =
        scenario.closeBlockersAfterWaitReasons !== undefined &&
        waitReasonCalls > scenario.closeBlockersAfterWaitReasons;
      const blockers = scenario.items.find((i) => i.id === item.id)?.blockedBy ?? [];
      const open = blockers.filter(
        (id) =>
          typeof id === 'number' &&
          !closed.has(id) &&
          !(outside && !scenario.items.some((i) => i.id === id)),
      );
      if (open.length > 0)
        return skip(item.id, `blocked by ${open.map((id) => `#${id}`).join(', ')}`);
      for (const value of blockers.filter((b) => typeof b === 'string')) {
        const state = blockerState(parseObjective(value), reader);
        if (state.state === 'waiting') return skip(item.id, state.reason);
      }
      return undefined;
    },
    needsDecision: () => scenario.needsDecision ?? false,
    parentFeature(item: Item): Item | undefined {
      if (scenario.featureReadsFail) {
        // counted over every tracker of $FAKE_DIR
        const file = path.join(dir, 'feature-reads');
        appendFileSync(file, '.');
        if (scenario.featureReadsFail.includes(readFileSync(file, 'utf8').length))
          throw new Error('HTTP 502: parent\ndetails');
      }
      const feature = scenario.features?.[item.id];
      return (
        feature && {
          ...feature,
          id: 1,
          url: 'https://example.test/issues/1',
          labels: ['feature'],
        }
      );
    },
    setStage: (item: Item, stage?: string) =>
      appendFileSync(
        path.join(dir, 'stages.jsonl'),
        `${JSON.stringify({ id: item.id, stage: stage ?? null, repo: named })}\n`,
      ),
    syncStageLabels: () => {
      if (named) record({ call: 'syncStageLabels', repo });
      return [];
    },
    removeLabel: (item: Item, label: string) => {
      if (label.startsWith('agent:')) throw new Error(`refused: ${label}`);
      record({ call: 'removeLabel', id: item.id, label, repo: named });
    },
    issueMark: (nr: number) => {
      const item = scenario.items.find((i) => i.id === nr);
      if (!item) throw new Error(`no issue #${nr}`);
      return {
        body: item.body ?? 'body of the issue',
        labels: ['pbi', ...(item.labels ?? [])],
        comments: (item.comments ?? []).map((c, at) => ({ id: at + 1, ...c })),
      };
    },
    // the login `reader` has only read access
    canWrite: (login: string) => login !== 'reader',
    labelPull: (pull: Pull, label: string) =>
      record({ call: 'labelPull', pull: pull.id, label, repo: named }),
    rerunJob: (job: number) => record({ call: 'rerunJob', job, repo: named }),
    commentOnce: (item: Item, marker: string, body: string) =>
      appendFileSync(
        path.join(dir, 'comments.jsonl'),
        `${JSON.stringify({ id: item.id, marker, body })}\n`,
      ),
    // the verdict as the loop writes it, read by the tests from verdicts.jsonl; the reads come from the scenario
    recordVerdict: (
      pull: Pull,
      review: Verdict,
      head: string,
      risk?: string,
      executor?: Executor,
    ) =>
      appendFileSync(
        path.join(dir, 'verdicts.jsonl'),
        `${JSON.stringify({ id: pull.id, head, body: markBody(review, head, risk, executor) })}\n`,
      ),
    // `## Risk` of the pull request: what a session wrote (`body-<pull>`), else the first level of `risks`, else low
    pullBody(pull: Pull): string {
      const file = path.join(dir, `body-${pull.id}`);
      if (existsSync(file)) return readFileSync(file, 'utf8');
      const level = [scenario.risks?.[itemOf(pull)]].flat()[0] ?? 'low';
      return level === 'none'
        ? '## Summary\n\nchange\n'
        : `## Risk\n\nLevel: ${level}. x. Backout: revert.\n`;
    },
    recordedVerdicts: (pull: Pull) =>
      reviewMarks(
        (scenario.pullComments?.[String(pull.id)] ?? []).map(({ login, body, edited }) => ({
          body,
          user: { login },
          created_at: '2026-01-01T00:00:00Z',
          updated_at: edited ? '2026-01-02T00:00:00Z' : '2026-01-01T00:00:00Z',
        })),
        FAKE_LOGIN,
      ),
    pullOf(item: Item): Pull | undefined {
      if (!existsSync(path.join(dir, `pr-${item.id}`))) return undefined;
      const id = 100 + item.id;
      return {
        id,
        title: item.title,
        url: `https://example.test/pull/${id}`,
        branch: `feat/${item.id}-fake`,
        ...((scenario.twoPulls ?? []).includes(item.id) && {
          others: [`https://example.test/pull/${id + 50}`],
        }),
      };
    },
    loopPulls() {
      return scenario.items
        .filter((i) => existsSync(path.join(dir, `pr-${i.id}`)) && !closed.has(i.id))
        .map((i) => {
          const item = this.items().find((x) => x.id === i.id)!;
          return {
            item,
            pull: this.pullOf(item)!,
            foreign: (scenario.foreignCommits ?? []).includes(i.id),
            ...(scenario.handedOver?.[i.id] && { handed: scenario.handedOver[i.id] }),
          };
        });
    },
    mergedPullOf(item: Item): Pull | undefined {
      const sessions = path.join(dir, 'sessions.jsonl');
      const started =
        existsSync(sessions) &&
        readFileSync(sessions, 'utf8')
          .split('\n')
          .some((line) => line && JSON.parse(line).id === item.id);
      // a merge of any tracker of $FAKE_DIR: the merge gate loads its own
      const byRun =
        (scenario.recordsMerges ?? true) &&
        readLines(path.join(dir, 'merges.jsonl')).some((line) => line.pull === 100 + item.id);
      const isMerged =
        byRun ||
        (scenario.mergedBefore ?? []).includes(item.id) ||
        ((scenario.mergedDuring ?? []).includes(item.id) && started);
      if (!isMerged) return undefined;
      return {
        id: 100 + item.id,
        title: item.title,
        url: `https://example.test/pull/${100 + item.id}`,
        branch: `feat/${item.id}-fake`,
      };
    },
    pullRequest(id: number): { pull: Pull; base: string } {
      const reads = (pullReads += 1);
      // the base the run opened it into: a gate CLI loads its tracker without one
      const into = path.join(dir, 'pull-base');
      const bases = scenario.pullBases ?? [
        existsSync(into) ? readFileSync(into, 'utf8') : 'release/next',
      ];
      return {
        pull: {
          id,
          title: `fake #${id}`,
          url: `https://example.test/pull/${id}`,
          branch: `feat/${id}-fake`,
        },
        base: bases[Math.min(reads - 1, bases.length - 1)],
      };
    },
    gate(pull: Pull, { queued = false }: { queued?: boolean } = {}): Gate {
      if (merged.has(itemOf(pull)) || mergedElsewhere(pull)) return { state: 'merged' };
      if (scenario.gateBlockMs) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, scenario.gateBlockMs);
      }
      if (scenario.stopInGate) {
        process.kill(process.pid, 'SIGINT');
        // the kernel delivers a signal to its own process asynchronously: wait until the handler has queued it
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      }
      const entry = path.join(dir, `queued-${pull.id}`);
      // out of the queue until it is added again: only the caller that added it still reads the removal
      const removed = path.join(dir, `removed-${pull.id}`);
      if (scenario.queue && existsSync(entry) && (queued || !existsSync(removed))) {
        const head = readFileSync(entry, 'utf8');
        if (!queued) return { state: 'queued', head };
        const step = scenario.queue[Math.min(queueReads(), scenario.queue.length - 1)]!;
        if (step === 'queued') return { state: 'queued', head };
        if (step !== 'merged') {
          writeFileSync(removed, '');
          return { state: 'removed', detail: step.removed, head, cause: step.cause ?? 'other' };
        }
        mergeNow(pull, head);
        return { state: 'merged', head };
      }
      const marked = path.join(dir, `conflict-${pull.id}`);
      const conflicting = scenario.shared && existsSync(marked) && readFileSync(marked, 'utf8');
      if (
        scenario.conflictHeads?.includes(pushed(pull.id) ?? 'abc123') ||
        conflicting === (pushed(pull.id) ?? 'abc123')
      )
        return { state: 'conflict', detail: `conflicts with ${base ?? 'release/next'}` };
      const gates = scenario.gates ?? [{ state: 'ready', reported: true, head: 'abc123' }];
      const gate = gates[Math.min(countGate(), gates.length - 1)];
      if (gate === 'throw') throw new Error('network down');
      if (scenario.queue && gate.state === 'ready')
        return { ...gate, head: pushed(pull.id) ?? gate.head, queue: true };
      const head = pushed(pull.id);
      if (head && 'head' in gate) return { ...gate, head };
      // merged by a person: the item closes like after a merge of the loop
      if (gate.state === 'merged') merged.add(itemOf(pull));
      return gate;
    },
    merge(pull: Pull, head: string): void {
      if (scenario.mergeRefused) throw new Error(scenario.mergeRefused);
      if (scenario.queue) {
        record({ call: 'enqueue', pull: pull.id, head, repo: named });
        writeFileSync(path.join(dir, `queued-${pull.id}`), head);
        rmSync(path.join(dir, `removed-${pull.id}`), { force: true });
        return;
      }
      record({ call: 'merge', pull: pull.id, head, repo: named });
      mergeNow(pull, head);
    },
    // its own file: what a run closes is no call two leaf flows have in common
    closeIssue(item: Item): void {
      if (scenario.closeFails) throw new Error('HTTP 403');
      appendFileSync(
        path.join(dir, 'closes.jsonl'),
        `${JSON.stringify({ id: item.id, repo: named })}\n`,
      );
      closed.add(item.id);
      // an issue of `repositories` reads as closed from now on, for every later tracker too
      const issue = repository(repo)?.issues?.find((i) => i.number === item.id);
      if (!issue) return;
      issue.state = 'closed';
      const file = path.join(dir, 'scenario.json');
      const stored: Scenario = JSON.parse(readFileSync(file, 'utf8'));
      stored.repositories![repo]!.issues!.find((i) => i.number === item.id)!.state = 'closed';
      writeFileSync(file, JSON.stringify(stored));
    },
    dropBranch: (pull: Pull) => record({ call: 'dropBranch', pull: pull.id }),
    requiredChecks: () => {
      if (scenario.required === 'throw') throw new Error('HTTP 502');
      return scenario.required ?? ['ci'];
    },
    baseState(): BaseState {
      const states = scenario.base ?? ['green'];
      const state = states[Math.min(baseCalls, states.length - 1)];
      baseCalls += 1;
      if (state === 'throw') throw new Error('network down');
      return {
        state,
        failed: state === 'red' ? [{ name: 'ci', url: 'https://example.test/runs/1' }] : [],
      };
    },
    failedChecks: () => [{ name: 'ci', log: 'FAILED test x' }],
    queueFailedChecks: () => {
      if (scenario.queueRed === 'throw') throw new Error('network down');
      return scenario.queueRed ?? [];
    },
    // the failure goes once the Bug that repairs the base is delivered
    sharedRed: () => (baseBug ? [] : (scenario.sharedRed ?? [])),
    rerunFailed: () => record({ call: 'rerun' }),
    rerunChecks: () => {
      record({ call: 'rerunChecks' });
      return 1;
    },
    reportBaseRed(): Item {
      record({ call: 'baseBug' });
      baseBug = {
        id: 900,
        title: '[Bug] fix: release/next is red (ci)',
        url: 'https://example.test/issues/900',
        labels: ['bug'],
        body: 'body of the bug',
      };
      return baseBug;
    },
    changedFiles(): string[] {
      if (scenario.stopInChangedFiles) {
        process.kill(process.pid, 'SIGINT');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      }
      fileReads = countCall('file-reads', () => fileReads) + 1;
      if (fileReads <= (scenario.filesFailures ?? 0)) throw new Error('HTTP 500');
      const reads = fileReads - (scenario.filesFailures ?? 0);
      const files = reads > 1 ? (scenario.filesLater ?? scenario.files) : scenario.files;
      return files ?? ['src/a.ts'];
    },
    diffOf() {
      if (scenario.diff === 'throw') throw new Error('HTTP 500');
      // with a test by default: source without one raises the review floor
      const files = scenario.files ?? ['src/a.ts', 'test/a.test.ts'];
      return scenario.diff ?? files.map((path) => ({ path, lines: 1, characters: 20 }));
    },
    // `abc123` is a tag of the fixture repository: the loop checks the head out for the review
    compareRefs: (pull: Pull, head?: string) => {
      compareCalls++;
      const current =
        scenario.pushedAtCompare && compareCalls >= scenario.pushedAtCompare
          ? 'def456'
          : (pushed(pull.id) ?? 'abc123');
      return { base: 'base-sha', head: head ?? current };
    },
    fileAt(sha: string, file: string): string | undefined {
      if (file === '.agents/config.json') {
        if (scenario.projectConfig === 'throw') throw new Error('HTTP 500');
        return sha === 'base-sha' ? scenario.projectConfig?.base : scenario.projectConfig?.head;
      }
      const contents = /cargo\.toml$/i.test(file)
        ? scenario.cargoToml
        : /pnpm-workspace\.yaml$/i.test(file)
          ? scenario.pnpmWorkspace
          : /pyproject\.toml$/i.test(file)
            ? scenario.pyproject
            : /go\.mod$/i.test(file)
              ? scenario.goMod
              : /directory\.packages\.props$/i.test(file)
                ? scenario.packagesProps
                : scenario.packageJson;
      if (!contents) throw new Error('HTTP 500');
      return sha === 'base-sha' ? contents.base : contents.head;
    },
    defaultBranch: () => 'main',
    releaseTests: (): Item[] =>
      (scenario.releaseTests ?? []).map((id) => ({
        id,
        title: '[PBI] test: release candidate',
        url: `https://example.test/issues/${id}`,
        labels: ['release-test'],
        body: '',
      })),
    releaseCommits: () => scenario.releaseCommits ?? 1,
    foreignPulls: (): Pull[] => scenario.foreignPulls ?? [],
    publishState: (): PublishState => scenario.publish ?? { state: 'none' },
    releasePull: (): Pull | undefined =>
      scenario.openReleasePull
        ? {
            id: 900,
            title: 'release: release/next',
            url: 'https://example.test/pull/900',
            branch: 'release/next',
          }
        : undefined,
    retroComment(marker: string): string | undefined {
      const file = path.join(dir, 'retro.json');
      if (!existsSync(file)) return undefined;
      const comments: Record<string, string> = JSON.parse(readFileSync(file, 'utf8'));
      return Object.keys(comments).find((url) => comments[url]?.startsWith(marker));
    },
    ensureReleasePull(): Pull {
      record({ call: 'releasePull', repo });
      if (scenario.releaseOnPull?.includes(repo))
        appendFileSync(
          path.join(dir, 'released.jsonl'),
          `${JSON.stringify({ repo, milestone: selection.milestone })}\n`,
        );
      return {
        id: 900,
        title: 'release: release/next',
        url: 'https://example.test/pull/900',
        branch: 'release/next',
      };
    },
    hasRetroFeature: () => scenario.retroFeature ?? true,
    isRetroComment: (url: string, marker: string) =>
      existsSync(path.join(dir, 'retro.json')) &&
      JSON.parse(readFileSync(path.join(dir, 'retro.json'), 'utf8'))[url]?.startsWith(marker) ===
        true,
    linkRetro: (pull: Pull, url: string) => record({ call: 'linkRetro', pull: pull.id, url }),
    sessionEnv: (token: string) => ({ GH_TOKEN: token }),
  };
}
