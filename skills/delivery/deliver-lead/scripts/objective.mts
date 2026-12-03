// The Objective step of deliver-lead (#1275): one lead for an `[Objective]` over several repositories. Every call reads
// the plan of the Objective again (`objectivePlan` of the deliver skill) and returns one action, as the tree step does.
// The next leaf is the first one the plan calls ready, repositories in the start order of the plan, then by number; a
// leaf labelled `agent:handover` is held, a leaf merged and still open is held, a leaf this run took is never taken
// again. Leaves are in flight up to `deliver.parallel` per repository and `deliver.maxSessions` in the run (#1277), counted from the events; each leaf flow (`leafStep`) runs in this process with the tracker of its
// repository, and every `start-worker` action carries the `repo` of its leaf. A refused start starts no further leaf, in
// any repository. Gaps of the plan end the run before any start. At the end the Features of the plan whose sub-issues
// are all closed are closed in their repositories, and the report names per repository what was delivered and what
// waits, and each Feature. The leaves in flight are the frontier of `frontier.mts`.
//
// The triage of a held leaf (#1279): a leaf whose leaf flow ended in this run as `owner-decides` or `failed`, and an
// open leaf the plan holds for `needs-decision`, is judged by one `deliver-triage` worker before the owner looks, once
// per case and run (`triage-flow.mts`: its state is the `deliver.triage.*` events, the report lists `triaged` and
// `needsYou`). `owner-merges` and `refused` get no worker.
//
// Events (profile deliver@2), one run file as an Objective run of the loop writes it: every event carries
// `deliver.objective`; the task `objective` holds `task.started`, per leaf step.started `leaf` (`deliver`: repo, issue,
// title) and step.finished `leaf` (the reason as the step text; `deliver`: repo, issue, outcome, class, pr, refused),
// `progress` and `task.finished` with the report. The events of a leaf flow are those of its repository: they carry
// `deliver.repo`, and their task ids are `<owner>/<repo>:issue-<n>` (`objectiveStream`, `unitEvents`).
//
// The release of a delivered unit (#1278): a unit is the milestone of a repository's Features (a Feature without one is
// a unit of its own). Once its Features are closed and its milestone is not released, `release-gate` runs once per run
// (step `release-gate` of the task `objective`, read from the events on a later call) and one attention
// `release-<repo>@<milestone>` (`deliver.release`, `needsYou`) hands the release to the owner. The step opens and
// merges no release pull request; `units` of each repository in the report lists the gate word and the retro.
//
// The wait for an upstream release (#1276): a leaf held only by `upstream … not released` reasons waits. Each
// repository with such leaves has one attention `waiting-<repo>` (`deliver.waiting-upstream`, `needsYou` when nothing
// runs), written when its text or `needsYou` changes and resolved when the reason is gone. When nothing is in flight
// and only such leaves could still start, the step returns a `wait-any` without handles; after `deliver.handoverMinutes`
// (default 120) since the last leaf ended (or the task started) it ends `held` and names the releases. The start of
// the wait is read from the events, never kept.
//
// The member kind of a repository (#1280): `deliver.objectiveMember` of its `.agents/config.json` at the base branch,
// read through its tracker once per run and recorded (`member-flow.mts`). `lead` (the default) is the leaf flow above.
// A `loop` repository gets no leaf of the lead: per open, not deferred Feature with a ready leaf one `loop-member`
// worker runs `deliver-loop --feature`, counted as one leaf in flight of its repository and waited for within
// `MEMBER_BUDGET_S`. A config that cannot be read holds its repository; another value is a usage error before any start.
import path from 'node:path';
import { runOrigin } from '../../deliver/scripts/event-dir.mts';
import { type Tone, reasonCode } from '../../deliver/scripts/events.mts';
import { type RunEvent, readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { releaseGate } from '../../deliver/scripts/gates/release-gate.mts';
import { UsageError } from '../../deliver/scripts/gates/result.mts';
import {
  type IssueRef,
  type ObjectivePlan,
  type PlanFeature,
  type PlanLeaf,
  isKind,
  milestoneKey,
  objectivePlan,
  parseObjective,
} from '../../deliver/scripts/objective.mts';
import { objectiveStream, unitEvents } from '../../deliver/scripts/objective-report.mts';
import type { Item, Tracker } from '../../deliver/scripts/tracker.mts';
import type { TriageCase } from '../../deliver/scripts/triage.mts';
import {
  type FeatureState,
  type LeafRef,
  type Taken,
  closeFeature,
  fieldsOf,
  frontier,
  keyOf,
  oneLine,
  oneWait,
  sameRepo,
  stepName,
  withClose,
} from './frontier.mts';
import {
  type Action,
  BACKOFF_S,
  type EndClass,
  type EventView,
  GATES,
  type LeafGates,
  type LeafInput,
  type LeftOpen,
  type ProjectConfig,
  type Report,
  eventWriter,
  finishRun,
  leftOpen,
  runFolder,
} from './leaf.mts';
import { type KindOf, memberFlow, readKind, recordKind, recordedKinds } from './member-flow.mts';
import { type TriageStart, triageFlow } from './triage-flow.mts';
import type { Delivered } from './tree.mts';

/** What the lead executes next: an action of the leaf in flight, a wait for it, or `end`. */
export type ObjectiveAction =
  | Exclude<Action, { do: 'end' }>
  | TriageStart
  | { do: 'end'; report: ObjectiveReport; close?: string[] };

/** A leaf that is not delivered, and why; `class` when its leaf flow ended in this run; `title` when it was read. */
export type Waiting = {
  repo: string;
  number: number;
  title?: string;
  reason: string;
  class?: EndClass;
};

/** A Feature of the plan at the end of the run; a deferred one is never closed here. */
export type ObjectiveFeature = FeatureState & { deferred?: true };

/**
 * A unit of a repository that is delivered (#1278): the milestone of its Features, or one Feature without a milestone.
 * A milestone unit has the word of `release-gate`; a Feature without a milestone has none.
 */
export type ObjectiveUnit = {
  /** The milestone, or `#<feature>`. */
  unit: string;
  gate?: {
    result: string;
    reason: string;
    /** The retro comment, when there is one. */
    retro?: string;
    /** No retro yet: the command an owner runs in a checkout of the repository (named, never run by the lead). */
    retroCommand?: string;
  };
};

export type ObjectiveRepository = {
  repo: string;
  /** The leaves this run started that are delivered. */
  delivered: Delivered[];
  waiting: Waiting[];
  features: ObjectiveFeature[];
  /** The delivered units: each milestone with the gate word, each Feature without a milestone. */
  units: ObjectiveUnit[];
};

export type ObjectiveReport = {
  ref: string;
  /** `done`: no leaf of the Objective is open. */
  outcome: 'done' | 'held';
  reason: string;
  /** The only open Features are deferred: the Objective is released in part. */
  partlyReleased: boolean;
  /** The open Features without an open PBI or Bug: the run ended before any start. */
  gaps?: string[];
  /** In the start order of the plan. */
  repositories: ObjectiveRepository[];
  /** The workers of this run whose terminal is still open; absent when none. */
  open?: (LeftOpen & { repo: string })[];
  /** `report.md` of the run (#1367). */
  runReport?: string;
  /** What the triage of the run applied: an answer, a leaf dropped from the run, a CI job re-run (#1279). */
  triaged?: string[];
  /** The cases the lead may not apply: the triage's prepared decision or drafted follow-up, with its file. */
  needsYou?: string[];
};

/** The input of the Objective step: what `leafStep` takes for every leaf, and the Objective. */
export type ObjectiveInput = Omit<
  LeafInput,
  'issue' | 'tracker' | 'trackerAt' | 'view' | 'gates' | 'merging' | 'progress' | 'runDir'
> & {
  /** The tracker of the lead's checkout: it reads the plan of the Objective. */
  tracker: Tracker;
  /** The tracker of a repository for pull requests into `base`; with `milestone` its selection is that milestone (`release-gate`). */
  trackerOf: (repo: string, base: string, milestone?: string) => Tracker | Promise<Tracker>;
  /** `release-gate` of a delivered unit; the tests count its calls. */
  releaseGate?: typeof releaseGate;
  /** `<owner>/<repo>#<nr>` of the Objective. */
  ref: string;
  /** The project config of the lead's checkout: it holds for every repository. */
  config?: ProjectConfig & { deliver?: { parallel?: unknown; maxSessions?: unknown } };
  /** The gates of the leaf flow; `guard` and `merge-approved` get `--repo` of the leaf appended. */
  leafGates?: Partial<LeafGates>;
  /** The `SKILL.md` of `deliver` whose loop a member runs; default the one next to this lead (a test names none). */
  deliverSkill?: () => string | undefined;
};

/** How long the lead waits for one loop member (#1280): a whole `deliver-loop --feature`, 6 hours. */
export const MEMBER_BUDGET_S = 6 * 60 * 60;

const RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TASK = 'objective';
const HANDOVER = 'handed over (agent:handover): a person decides';
const MERGED_OPEN = 'merged, the issue is still open';
/** One reason of a leaf that waits for a release of another repository or Feature (`requirementState`, `blockerState`). */
const UPSTREAM = /^upstream (\S+) not released$/;
const WAITING = 'deliver.waiting-upstream';
const HANDOVER_MINUTES = 120;
const RELEASE_STEP = 'release-gate';
const RELEASE = 'deliver.release';

/**
 * One step of the Objective flow: the next action for the Objective `ref` in `run`. Throws for wrong input (the CLI
 * reports `usage`) and when the plan cannot be read (`fail`, no leaf is taken).
 */
export async function objectiveStep(input: ObjectiveInput): Promise<ObjectiveAction> {
  const action = await objectiveOnce(input);
  if (action.do === 'end') {
    const runReport = finishRun(input, action.report.outcome === 'done', action.report.reason, {
      objective: input.ref,
    });
    if (runReport) action.report = { ...action.report, runReport };
  }
  return action;
}

async function objectiveOnce(input: ObjectiveInput): Promise<ObjectiveAction> {
  const { tracker, ref, run, result } = input;
  let target: IssueRef;
  try {
    target = parseObjective(ref);
  } catch {
    throw new UsageError(`no Objective <owner>/<repo>#<nr>: ${ref}`);
  }
  if (!RUN.test(run)) throw new UsageError(`no run id: ${run}`);
  if (!input.events)
    throw new UsageError('no events directory: set AGENT_EVENTS_DIR (the events are the state)');
  const eventsDir = input.events;
  const now = input.now ?? Date.now;
  const cwd = input.cwd ?? process.cwd();
  const base = input.config?.deliver?.base ?? 'release/next';
  const limitMinutes = input.config?.deliver?.handoverMinutes ?? HANDOVER_MINUTES;
  if (!Number.isInteger(limitMinutes) || limitMinutes < 0)
    throw new UsageError('deliver.handoverMinutes needs a whole number from 0');
  // the limits of the loop's Objective run, from the config of the lead's checkout
  const parallel = Number(input.config?.deliver?.parallel ?? 1);
  if (!Number.isInteger(parallel) || parallel < 1)
    throw new UsageError('deliver.parallel needs a whole number from 1');
  const maxSessions = Number(input.config?.deliver?.maxSessions ?? 3);
  if (!Number.isInteger(maxSessions) || maxSessions < 1)
    throw new UsageError('deliver.maxSessions needs a whole number from 1');

  const all = readRunEvents(eventsDir, run) ?? [];
  const write = eventWriter(eventsDir, run, all, now);
  const stream = objectiveStream(
    {
      open: () => ({ run, dir: eventsDir, origin: runOrigin(cwd) }),
      emit: (type, body, tone) => write(type, body, tone),
    },
    ref,
  );
  const emit = (type: string, body: Record<string, unknown>, tone?: Tone) =>
    stream.emit(type, body, tone);
  const ofTask = (type: string) =>
    all.filter((event) => event.task === TASK && event.type === type);
  const first = ofTask('task.started')[0];
  if (first && fieldsOf(first, 'deliver').ref !== ref)
    throw new UsageError(`run ${run} leads ${String(fieldsOf(first, 'deliver').ref)}, not ${ref}`);
  const ended = ofTask('task.finished').at(-1);
  if (ended)
    return withClose<ObjectiveAction>(
      { do: 'end', report: fieldsOf(ended, 'deliver').report as ObjectiveReport },
      result,
      all,
    );

  const objective = first ? undefined : tracker.issue(target);
  if (!first && (!objective || !isKind(objective, 'objective')))
    throw new UsageError(`${ref} is no Objective`);
  // the plan first: a plan that cannot be read writes nothing (the CLI reports `fail`)
  let current = objectivePlan(ref, tracker);

  /** The tracker of each repository, by its lower-case name, loaded once per call. */
  const trackers = new Map<string, Tracker>();
  const load = async (repo: string) => {
    if (!trackers.has(repo.toLowerCase()))
      trackers.set(repo.toLowerCase(), await input.trackerOf(repo, base));
  };
  const trackerFor = (repo: string): Tracker => {
    const found = trackers.get(repo.toLowerCase());
    if (!found) throw new Error(`no tracker of ${repo}`);
    return found;
  };
  for (const { repo } of current.repositories) await load(repo);

  // the member kind of every repository, read once per run: a wrong value ends the step before anything is written
  const kinds = recordedKinds(all);
  const unrecorded = new Map<string, KindOf>();
  for (const { repo } of current.repositories) {
    const at = trackerFor(repo);
    if (!kinds.has(at.repo.toLowerCase()) && !unrecorded.has(at.repo.toLowerCase()))
      unrecorded.set(at.repo.toLowerCase(), readKind(at, base));
  }

  if (!all.some((event) => event.type === 'run.started'))
    emit('run.started', {
      profiles: ['deliver@2'],
      origin: runOrigin(cwd),
      subject: {
        kind: `${tracker.name}.issue`,
        id: ref,
        title: objective?.title || ref,
        ...(objective?.url && { url: objective.url }),
      },
    });
  if (!first) emit('task.started', { task: TASK, deliver: { ref } });
  for (const [key, kind] of unrecorded) {
    recordKind(emit, trackerFor(key).repo, kind);
    kinds.set(key, kind);
  }
  /** The member kind of a repository; a repository the run never read is the lead's. */
  const kindOf = (repo: string): KindOf => kinds.get(repo.toLowerCase()) ?? { kind: 'lead' };
  const isLead = (repo: string) => {
    const kind = kindOf(repo);
    return 'kind' in kind && kind.kind === 'lead';
  };

  const views = new Map<string, EventView>();
  /** The events of one repository, as its own run would have them, and the writer that qualifies its events. */
  const viewOf = (repo: string): EventView => {
    let view = views.get(repo);
    if (!view) {
      view = {
        read: () => unitEvents(readRunEvents(eventsDir, run) ?? [], repo),
        emit: stream.unit(repo, 'lead').emit,
      };
      views.set(repo, view);
    }
    return view;
  };
  let runRoot: string | undefined;
  const given: LeafGates = { ...GATES, ...input.leafGates };
  const {
    ref: _ref,
    leafGates: _gates,
    result: _result,
    trackerOf,
    releaseGate: _release,
    tracker: _own,
    deliverSkill: _skill,
    ...shared
  } = input;
  /** What `leafStep` takes for a leaf: the tracker, events, run folder and gates of its repository. */
  const leafInput = (leaf: LeafRef) => {
    const at = trackerFor(leaf.repo);
    const inRepo = ['--repo', at.repo];
    const root = (runRoot ??= runFolder(cwd, run));
    return {
      ...shared,
      tracker: at,
      trackerAt: (into: string) => (into === base ? at : trackerOf(at.repo, into)),
      view: viewOf(at.repo),
      // issue numbers repeat across repositories: each has a folder of its own
      runDir: path.join(root, ...at.repo.split('/')),
      gates: {
        ...given,
        // the lead has no checkout of the repository: nothing was merged since a worktree it never made
        mergedMeanwhile: () => ({
          result: 'pass' as const,
          reason: 'new worktree',
          evidence: { commits: [], files: [] },
        }),
        guard: (args: string[]) => given.guard([...args, ...inRepo]),
        mergeApproved: (args: string[]) => given.mergeApproved([...args, ...inRepo]),
      },
    };
  };
  /** `leafStep` writes the run file too: the events are read again after it. */
  const reload = () => all.splice(0, all.length, ...(readRunEvents(eventsDir, run) ?? []));
  const leaves = frontier({
    events: all,
    task: TASK,
    // the most leaves in flight in the run: `single` (every result is its leaf's) holds only when that is one
    parallel: Math.min(maxSessions, parallel * Math.max(1, current.repositories.length)),
    now,
    sessionSeconds: input.sessionSeconds,
    leafInput,
    reload,
  });
  for (const taken of leaves.takes()) await load(taken.repo);

  /** The canonical name of a repository: the one its tracker gives, which the events of its leaves carry. */
  const canonical = (repo: string) => trackerFor(repo).repo;
  const item = (number: number, title = ''): Item => ({
    id: number,
    title,
    url: '',
    labels: [],
    body: '',
  });

  /** The leaves this run took: none is taken a second time. */
  const skip = new Set(leaves.takes().map(keyOf));
  /** Leaves the plan calls ready that are held all the same: handed over, or merged and still open. */
  const held = new Map<string, Waiting>();
  /** A leaf ended since the plan was read: the next pick reads it again. */
  let stale = false;
  const triage = triageFlow({
    all,
    emit: (type, body, tone, repo) => stream.emit(type, body, tone, repo),
    trackerFor,
    dirOf: (repo) => path.join((runRoot ??= runFolder(cwd, run)), ...repo.split('/')),
    base,
    now,
    sessionSeconds: input.sessionSeconds,
    layers: input.layers,
    config: input.config,
    reviewHarness: input.reviewHarness,
  });
  const members = memberFlow({
    all,
    emit: (type, body, tone, repo) => stream.emit(type, body, tone, repo),
    base,
    now,
    budget: MEMBER_BUDGET_S,
    harness: input.config?.deliver?.harness,
    layers: input.layers,
    ...(input.deliverSkill && { deliverSkill: input.deliverSkill }),
  });
  /** What is in flight in the run: the leaves of the lead and the loop members. */
  const flightCount = () => leaves.inFlight().length + members.running().length;

  /** The leaves the triage took out of the run (`drop`): the report does not list them as waiting. */
  const dropped = (leaf: LeafRef) => triage.outcome().dropped.has(keyOf(leaf));

  /** The open leaves of the plan in its order: repositories in start order, then by number; none of a deferred Feature. */
  const planLeaves = (plan: ObjectivePlan): PlanLeaf[] => {
    const seen = new Set<string>();
    return plan.repositories.flatMap(({ features }) =>
      features
        .flatMap((feature) => (feature.deferred ? [] : feature.leaves))
        .filter((leaf) => !seen.has(keyOf(leaf)) && seen.add(keyOf(leaf)))
        .sort((a, b) => a.number - b.number),
    );
  };

  /** The plan as the tracker says now: a leaf ended since the last read. */
  const fresh = () => {
    if (!stale) return;
    current = objectivePlan(ref, tracker);
    stale = false;
  };

  /** The next ready leaf of the plan that this run has not taken, as the tracker says now. */
  const next = (): (LeafRef & { title: string }) | undefined => {
    fresh();
    const flying = leaves.inFlight();
    if (flightCount() >= maxSessions) return undefined;
    for (const leaf of planLeaves(current)) {
      if (!leaf.ready || held.has(keyOf(leaf))) continue;
      const repo = canonical(leaf.repo);
      // a loop repository is delivered by its members, a held one by nobody
      if (!isLead(repo)) continue;
      // a repository at `deliver.parallel` takes no further leaf; the next repository may
      if (flying.filter((taken) => sameRepo(taken.repo, repo)).length >= parallel) continue;
      if (skip.has(keyOf({ repo, number: leaf.number }))) continue;
      const at = trackerFor(repo);
      const found = at.issue({ repo, number: leaf.number });
      const title = found?.title ?? '';
      if (found?.labels.includes('agent:handover')) {
        held.set(keyOf(leaf), { repo, number: leaf.number, title, reason: HANDOVER });
        continue;
      }
      if (at.mergedPullOf(item(leaf.number, title))) {
        held.set(keyOf(leaf), { repo, number: leaf.number, title, reason: MERGED_OPEN });
        continue;
      }
      return { repo, number: leaf.number, title };
    }
    return undefined;
  };

  /**
   * The next Feature of a `loop` repository for a member: open, not deferred, with a ready leaf, not given in this run,
   * its repository below `deliver.parallel` members and the run below `deliver.maxSessions`.
   */
  const nextFeature = () => {
    fresh();
    if (flightCount() >= maxSessions) return undefined;
    for (const { repo: name, features } of current.repositories) {
      const repo = canonical(name);
      const kind = kindOf(repo);
      if (!('kind' in kind) || kind.kind !== 'loop') continue;
      if (members.running().filter((m) => sameRepo(m.repo, repo)).length >= parallel) continue;
      for (const feature of features) {
        if (feature.deferred || feature.closed || members.given(repo, feature.number)) continue;
        if (!feature.leaves.some((leaf) => leaf.ready)) continue;
        const title = tracker.issue({ repo: feature.repo, number: feature.number })?.title ?? '';
        const own = feature.leaves.map((leaf) => ({
          repo: trackers.has(leaf.repo.toLowerCase()) ? canonical(leaf.repo) : leaf.repo,
          number: leaf.number,
        }));
        return { repo, feature: feature.number, title, leaves: own };
      }
    }
    return undefined;
  };

  const take = ({ repo, number, title }: LeafRef & { title: string }) =>
    emit('step.started', {
      task: TASK,
      step: { name: 'leaf', text: `the leaf flow of ${repo}#${number}` },
      deliver: { repo, issue: number, title },
    });

  /** The end of a leaf flow, as the Objective keeps it: its reason word for word. */
  const record = (leaf: Taken, report: Report) => {
    const refused = fieldsOf(leaves.finishedTask(leaf), 'deliver').refused === true;
    emit(
      'step.finished',
      {
        task: TASK,
        step: { name: 'leaf', text: report.reason },
        deliver: {
          repo: leaf.repo,
          issue: leaf.number,
          outcome: report.outcome,
          ...(report.class && { class: report.class }),
          ...(report.pr && { pr: report.pr }),
          ...(refused && { refused: true }),
        },
      },
      report.outcome === 'merged' ? 'success' : 'warning',
    );
  };

  /** A start the host refused: the next one would be refused as well, so no further leaf starts. */
  const refused = (): string | undefined => {
    const found = leaves
      .takes()
      .find((taken) => fieldsOf(taken.finished, 'deliver').refused === true);
    return found && String(fieldsOf(found.finished, 'step').text);
  };

  /** The core `progress` event: leaves this run took that ended, against the open leaves of the plan and the takes. */
  const progress = () => {
    const ids = new Set(leaves.takes().map(keyOf));
    for (const leaf of planLeaves(current)) ids.add(keyOf(leaf));
    const done = leaves.takes().filter((taken) => taken.finished).length;
    const last = all
      .filter((event) => event.type === 'progress' && event.task === undefined)
      .at(-1);
    if (last?.done === done && last?.total === ids.size) return;
    emit('progress', { done, total: ids.size, label: 'PBIs' });
  };

  /**
   * The repositories whose open leaves wait only for an upstream release, by attention id: the releases they wait for
   * and the text of the attention. A leaf held by any other reason as well, and a leaf this run took, do not count.
   */
  const upstream = () => {
    const found = new Map<string, { repo: string; releases: string[] }>();
    const covered = members.covered();
    for (const leaf of planLeaves(current)) {
      if (leaf.ready) continue;
      const repo = trackers.has(leaf.repo.toLowerCase()) ? canonical(leaf.repo) : leaf.repo;
      if (skip.has(keyOf({ repo, number: leaf.number }))) continue;
      // a leaf a member had, or of a repository whose config was not read, starts in no later step of this run
      if (covered.has(keyOf({ repo, number: leaf.number })) || !('kind' in kindOf(repo))) continue;
      // `blockReason` joins the upstream reasons of several blockers into one
      const parts = leaf.reasons.flatMap((reason) => reason.split(', '));
      if (parts.length === 0 || !parts.every((part) => UPSTREAM.test(part))) continue;
      const id = `waiting-${repo.toLowerCase()}`;
      const entry = found.get(id) ?? { repo, releases: [] };
      for (const part of parts) {
        const release = UPSTREAM.exec(part)![1]!;
        if (!entry.releases.includes(release)) entry.releases.push(release);
      }
      found.set(id, entry);
    }
    return new Map(
      [...found].map(([id, { repo, releases }]) => [
        id,
        {
          repo,
          releases,
          text: `${repo}: ${releases.map((r) => `upstream ${r} not released`).join(', ')}`,
        },
      ]),
    );
  };

  /** The open `deliver.waiting-upstream` attentions of the run, by id, from its events. */
  const openAttentions = () => {
    const open = new Map<string, { repo: string; text: string; needsYou: boolean }>();
    for (const event of all) {
      const id = String(event.id ?? '');
      if (!id.startsWith('waiting-')) continue;
      if (event.type === 'attention.resolved') open.delete(id);
      else if (event.type === 'attention' && event.reason === WAITING)
        open.set(id, {
          repo: String(fieldsOf(event, 'deliver').repo ?? ''),
          text: String(event.text ?? ''),
          needsYou: event.needsYou === true,
        });
    }
    return open;
  };

  /**
   * Writes the attention of every waiting repository once per text and `needsYou` (`needsYou`: nothing runs), and
   * resolves the attention of a repository whose reason is gone. A repeated call writes nothing.
   */
  const attend = (needsYou: boolean) => {
    fresh();
    const waits = upstream();
    const open = openAttentions();
    for (const [id, { repo }] of open)
      if (!waits.has(id)) stream.emit('attention.resolved', { id }, 'neutral', repo);
    for (const [id, { repo, text }] of waits) {
      const was = open.get(id);
      if (was?.text === text && was.needsYou === needsYou) continue;
      if (was) stream.emit('attention.resolved', { id }, 'neutral', repo);
      stream.emit(
        'attention',
        { id, reason: WAITING, text: text.slice(0, 1000), needsYou },
        needsYou ? 'warning' : 'info',
        repo,
      );
    }
    return waits;
  };

  /** A unit of the plan: the milestone of the Features of a repository, or one Feature without a milestone. */
  type PlanUnit = {
    repo: string;
    name: string;
    milestone?: string;
    features: Extract<PlanFeature, { deferred: false }>[];
  };
  const unitsOfPlan = (): PlanUnit[] => {
    const units = new Map<string, PlanUnit>();
    for (const { repo: name, features } of current.repositories) {
      const repo = trackers.has(name.toLowerCase()) ? canonical(name) : name;
      for (const feature of features) {
        if (feature.deferred) continue;
        const { milestone } = feature;
        const key = milestone
          ? `${repo.toLowerCase()}@${milestoneKey(milestone) ?? milestone}`
          : `${repo.toLowerCase()}#${feature.number}`;
        const unit = units.get(key) ?? {
          repo,
          name: milestone ?? `#${feature.number}`,
          ...(milestone && { milestone }),
          features: [],
        };
        unit.features.push(feature);
        units.set(key, unit);
      }
    }
    return [...units.values()];
  };

  /** The Feature is closed, or all its sub-issues are (the end closes it): read from the tracker of its repository. */
  const featureDelivered = (repo: string, feature: PlanUnit['features'][number]): boolean => {
    if (feature.closed) return feature.leaves.length === 0;
    try {
      const below = trackerFor(repo).subIssues({ repo: feature.repo, number: feature.number });
      return below.length > 0 && below.every((issue) => issue.state === 'closed');
    } catch {
      return false;
    }
  };
  const unitDelivered = (unit: PlanUnit) =>
    unit.features.every((feature) => featureDelivered(unit.repo, feature));

  /** The milestone is released: it is closed. A failed read is no release. */
  const released = (unit: PlanUnit): boolean => {
    try {
      return trackerFor(unit.repo)
        .milestones(unit.repo)
        .some((m) => m.closed && milestoneKey(m.title) === milestoneKey(unit.milestone ?? ''));
    } catch {
      return false;
    }
  };

  type Gate = NonNullable<ObjectiveUnit['gate']>;
  const sameUnit = (event: RunEvent, unit: PlanUnit) => {
    const d = fieldsOf(event, 'deliver');
    return d.repo === unit.repo && d.unit === unit.name;
  };
  const gateOf = (unit: PlanUnit): Gate | undefined =>
    fieldsOf(
      ofTask('step.finished').find(
        (event) => stepName(event) === RELEASE_STEP && sameUnit(event, unit),
      ),
      'deliver',
    ).release as Gate | undefined;

  /**
   * `release-gate` of every delivered unit with a milestone, once per run: its result is an event of the run before the
   * attention that hands the release to the owner, and a later call takes the event. The gate only reads; a failed read
   * is the `fail` of that unit and ends nothing. Nothing here opens or merges a pull request.
   */
  const checkReleases = async () => {
    fresh();
    for (const unit of unitsOfPlan()) {
      if (!unit.milestone || !unitDelivered(unit) || released(unit)) continue;
      const milestone = unit.milestone;
      let found = gateOf(unit);
      if (!found) {
        let gate: Gate;
        try {
          const at = await input.trackerOf(unit.repo, base, milestone);
          const run = (input.releaseGate ?? releaseGate)({ tracker: at, milestone });
          const name = /\s/.test(milestone) ? JSON.stringify(milestone) : milestone;
          const { retroDone, retro } = run.evidence;
          gate = {
            result: run.result,
            reason: run.reason,
            ...(retro && { retro }),
            ...(retroDone === false && { retroCommand: `/retro --milestone ${name} --post` }),
          };
        } catch (error) {
          gate = {
            result: 'fail',
            reason: `release-gate not read: ${oneLine(String((error as Error)?.message ?? error))}`,
          };
        }
        found = gate;
        const of = { repo: unit.repo, unit: unit.name };
        emit('step.started', {
          task: TASK,
          step: { name: RELEASE_STEP, text: `release-gate ${unit.repo} ${milestone}` },
          deliver: of,
        });
        emit('step.finished', {
          task: TASK,
          step: { name: RELEASE_STEP, text: `release-gate: ${gate.result}` },
          deliver: { ...of, release: gate },
        });
      }
      const id = `release-${unit.repo.toLowerCase()}@${milestoneKey(milestone) ?? milestone}`;
      if (all.some((event) => event.type === 'attention' && event.id === id)) continue;
      stream.emit(
        'attention',
        {
          id,
          reason: RELEASE,
          text: `${unit.repo} ${milestone}: delivered, the release is yours (release-gate: ${found.result}, ${found.reason})`.slice(
            0,
            1000,
          ),
          needsYou: true,
        },
        'warning',
        unit.repo,
      );
    }
  };

  /**
   * The attention cases not triaged yet (#1279): a leaf of this run that ended as `owner-decides` or `failed` and is
   * still open, and an open leaf of the plan held for `needs-decision` that this run did not take. `owner-merges` and
   * `refused` are the owner's. Each case starts once per run (`start`), written before its action is returned.
   */
  const triageCases = () => {
    fresh();
    const cases: TriageCase[] = [];
    for (const taken of leaves.takes()) {
      const d = fieldsOf(taken.finished, 'deliver');
      if (!taken.finished || (d.class !== 'owner-decides' && d.class !== 'failed')) continue;
      if (
        trackerFor(taken.repo).issue({ repo: taken.repo, number: taken.number })?.state === 'closed'
      )
        continue;
      const text = oneLine(String(fieldsOf(taken.finished, 'step').text ?? ''));
      cases.push({
        kind: 'handover',
        repo: canonical(taken.repo),
        issue: taken.number,
        ...(typeof d.pr === 'string' && { pr: d.pr }),
        reason: reasonCode(text),
        text: text.slice(0, 1000),
      });
    }
    // a leaf of a running loop member is the loop's while it runs
    const looping = new Set(members.running().flatMap((m) => m.leaves.map(keyOf)));
    for (const leaf of planLeaves(current)) {
      if (leaf.ready || !leaf.reasons.includes('needs-decision')) continue;
      const repo = canonical(leaf.repo);
      if (skip.has(keyOf({ repo, number: leaf.number }))) continue;
      if (looping.has(keyOf({ repo, number: leaf.number }))) continue;
      cases.push({
        kind: 'needs-decision',
        repo,
        issue: leaf.number,
        reason: 'deliver.needs-decision',
        text: 'needs-decision: the issue waits for an answer',
      });
    }
    for (const kase of cases) triage.start(kase);
  };

  /** Since when no leaf is in flight, in milliseconds: the end of the last leaf, else the start of the task. */
  const idleSince = (): number => {
    const ends = [
      ...leaves.takes().map((taken) => Date.parse(String(taken.finished?.ts ?? ''))),
      ...members.ends(),
    ];
    const started = Date.parse(String(ofTask('task.started')[0]?.ts ?? ''));
    const known = [started, ...ends].filter((time) => Number.isFinite(time));
    return known.length > 0 ? Math.max(...known) : now();
  };

  /** The wait ended at `deliver.handoverMinutes`: the reason of the end. */
  let expired: string | undefined;

  /** The plan has gaps: the run ends before any start. */
  const gaps = leaves.takes().length === 0 && members.started() === 0 ? current.gaps : [];
  if (gaps.length === 0) {
    progress();
    // a result of a triage worker is the triage's, never a leaf's; an answered case may free a leaf
    const handled = triage.take(result);
    if (handled.applied) stale = true;
    // a result of a loop member is the member's: its leaves are read from the tracker
    const member = members.take(handled.taken ? undefined : result);
    if (member.applied) stale = true;
    const results = leaves.route(handled.taken || member.taken ? undefined : result);
    /** The action of each leaf this call asked: no leaf is asked twice. */
    const asked = new Map<string, Exclude<Action, { do: 'end' }>>();
    for (;;) {
      for (const leaf of leaves.due(new Set(asked.keys()))) {
        const action = await leaves.ask(leaf, results);
        if (action.do !== 'end') {
          // the host makes the worktree in the repository of the leaf
          asked.set(
            keyOf(leaf),
            action.do === 'start-worker' ? { ...action, repo: leaf.repo } : action,
          );
          continue;
        }
        record(leaf, action.report);
        stale = true;
      }
      progress();
      await checkReleases();
      triageCases();
      const actions = leaves.inFlight().map((taken) => asked.get(keyOf(taken))!);
      const start = actions.find((action) => action.do === 'start-worker');
      if (start) {
        attend(false);
        return withClose(start, result, all);
      }
      const judge = triage.pending();
      if (judge) {
        attend(false);
        return withClose(judge, result, all);
      }
      const loop = members.pending();
      if (loop) {
        attend(false);
        return withClose(loop, result, all);
      }
      if (refused() === undefined) {
        const picked = next();
        if (picked) {
          take(picked);
          skip.add(keyOf(picked));
          continue;
        }
        const feature = nextFeature();
        if (feature) {
          // written before its start is returned: a repeated call starts no second loop on the Feature
          members.start(feature.repo, feature.feature, feature.title, feature.leaves);
          continue;
        }
      }
      const judging = triage.waits();
      const looping = members.waits();
      if (actions.length > 0 || judging.length > 0 || looping.length > 0) {
        attend(false);
        return withClose(
          oneWait([
            ...actions.filter((action) => action.do === 'wait-any'),
            ...judging,
            ...looping,
          ]),
          result,
          all,
        );
      }
      break;
    }
    fresh();
    // nothing runs and nothing is ready: leaves held only by an upstream release make the run wait for it
    const releases = [...new Set([...upstream().values()].flatMap((w) => w.releases))];
    if (refused() === undefined && releases.length > 0) {
      const waited = (now() - idleSince()) / 1000;
      if (waited < limitMinutes * 60) {
        attend(true);
        const timeout = Math.min(BACKOFF_S.max, Math.max(BACKOFF_S.min, Math.round(waited / 2)));
        return withClose<ObjectiveAction>(
          {
            do: 'wait-any',
            handles: [],
            timeout,
            why: `waiting for ${releases.join(', ')}: nothing else of ${ref} can start`,
          },
          result,
          all,
        );
      }
      expired = `waiting for ${releases.join(', ')}: yours to release`;
    }
  }

  if (gaps.length === 0) await checkReleases();
  attend(true);
  const report = endReport(gaps);
  emit(
    'task.finished',
    {
      task: TASK,
      outcome: report.outcome === 'done' ? 'succeeded' : 'skipped',
      text: report.reason,
      deliver: { ref, report },
    },
    report.outcome === 'done' ? 'success' : 'warning',
  );
  return withClose<ObjectiveAction>({ do: 'end', report }, result, all);

  /** The report of the end: per repository the leaves delivered and waiting, and the Features, closed when due. */
  function endReport(gaps: string[]): ObjectiveReport {
    const repositories = new Map<string, ObjectiveRepository>();
    const of = (repo: string): ObjectiveRepository => {
      const name = trackers.has(repo.toLowerCase()) ? canonical(repo) : repo;
      const key = name.toLowerCase();
      if (!repositories.has(key))
        repositories.set(key, { repo: name, delivered: [], waiting: [], features: [], units: [] });
      return repositories.get(key)!;
    };
    for (const { repo } of current.repositories) of(repo);
    const takes = leaves.takes();
    const taken = new Set(takes.map(keyOf));
    for (const { repo, number, title, finished } of takes) {
      const d = fieldsOf(finished, 'deliver');
      const reason = String(fieldsOf(finished, 'step').text ?? '');
      const at = trackerFor(repo);
      const found = at.issue({ repo, number });
      const leaf = { repo, number, title };
      if (found?.state === 'closed') {
        if (!['not_planned', 'duplicate'].includes(found.stateReason ?? ''))
          of(repo).delivered.push(
            d.outcome === 'merged'
              ? { ...leaf, ...(d.pr ? { pr: String(d.pr) } : {}), reason }
              : leaf,
          );
        continue;
      }
      if (dropped(leaf)) continue;
      of(repo).waiting.push(
        d.outcome === 'merged'
          ? { ...leaf, reason: MERGED_OPEN }
          : { ...leaf, ...(d.class ? { class: d.class as EndClass } : {}), reason },
      );
    }
    // the leaves of the loop members, as the tracker says: never from a file of the loop
    const looped = members.report(trackerFor);
    for (const leaf of looped.delivered) of(leaf.repo).delivered.push(leaf);
    for (const leaf of looped.waiting) if (!dropped(leaf)) of(leaf.repo).waiting.push(leaf);
    const covered = members.covered();
    const refusal = refused();
    for (const leaf of planLeaves(current)) {
      const repo = trackers.has(leaf.repo.toLowerCase()) ? canonical(leaf.repo) : leaf.repo;
      const key = keyOf({ repo, number: leaf.number });
      if (taken.has(key) || covered.has(key) || dropped({ repo, number: leaf.number })) continue;
      const known = held.get(keyOf(leaf));
      const kind = kindOf(repo);
      of(repo).waiting.push(
        known ?? {
          repo,
          number: leaf.number,
          reason: !leaf.ready
            ? leaf.reasons.join(', ')
            : gaps.length > 0
              ? 'not started: the plan has gaps'
              : 'held' in kind
                ? `not started: ${kind.held}`
                : `not started: ${refusal ?? 'no start'}`,
        },
      );
    }
    // a gap ends the run before any start: no Feature is closed then
    for (const { repo, features } of current.repositories)
      for (const feature of features) {
        const issue = tracker.issue({ repo: feature.repo, number: feature.number });
        if (!issue) continue;
        const { number, title } = issue;
        const state: ObjectiveFeature = feature.deferred
          ? { number, title, closed: issue.state === 'closed', reason: 'deferred', deferred: true }
          : gaps.length > 0
            ? { number, title, closed: issue.state === 'closed', reason: issue.state }
            : { number, title, ...closeFeature(trackerFor(repo), issue) };
        of(repo).features.push(state);
      }
    // the delivered units; a Feature without a milestone only when it was open or this run delivered below it
    if (gaps.length === 0)
      for (const unit of unitsOfPlan()) {
        if (!unitDelivered(unit)) continue;
        if (unit.milestone) {
          if (released(unit)) continue;
          const gate = gateOf(unit);
          of(unit.repo).units.push({ unit: unit.name, ...(gate && { gate }) });
          continue;
        }
        const [feature] = unit.features;
        const touched =
          !feature!.closed ||
          trackerFor(unit.repo)
            .subIssues({ repo: feature!.repo, number: feature!.number })
            .some((issue) =>
              taken.has(keyOf({ repo: canonical(issue.repo), number: issue.number })),
            );
        if (touched) of(unit.repo).units.push({ unit: unit.name });
      }
    const judged = triage.outcome();
    const list = [...repositories.values()];
    const waiting = list.reduce((sum, r) => sum + r.waiting.length, 0);
    const openFeatures = list.flatMap((r) => r.features).filter((f) => !f.closed);
    const stillOpen = list.flatMap(({ repo }) =>
      leftOpen(all, repo).map((worker) => ({ repo, ...worker })),
    );
    return {
      ref,
      outcome: waiting > 0 || gaps.length > 0 ? 'held' : 'done',
      reason:
        gaps.length > 0
          ? `the plan of ${ref} has gaps (an open Feature without an open PBI or Bug): ${gaps.join(', ')}`
          : (refusal ??
            expired ??
            (waiting > 0
              ? `nothing of ${ref} is ready: ${waiting} held`
              : `no open PBI or Bug of ${ref}`)),
      partlyReleased: openFeatures.length > 0 && openFeatures.every((f) => f.deferred === true),
      ...(gaps.length > 0 && { gaps }),
      repositories: list,
      ...(stillOpen.length > 0 && { open: stillOpen }),
      ...(judged.triaged.length > 0 && { triaged: judged.triaged }),
      ...(judged.needsYou.length > 0 && { needsYou: judged.needsYou }),
    };
  }
}
