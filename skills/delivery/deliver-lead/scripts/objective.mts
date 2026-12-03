// The Objective step of deliver-lead (#1275): one lead for an `[Objective]` over several repositories. Every call reads
// the plan of the Objective again (`objectivePlan` of the deliver skill) and returns one action, as the tree step does.
// The next leaf is the first one the plan calls ready, repositories in the start order of the plan, then by number; a
// leaf labelled `agent:handover` is held, a leaf merged and still open is held, a leaf this run took is never taken
// again. One leaf is in flight at a time; its leaf flow (`leafStep`) runs in this process with the tracker of its
// repository, and every `start-worker` action carries the `repo` of its leaf. A refused start starts no further leaf, in
// any repository. Gaps of the plan end the run before any start. At the end the Features of the plan whose sub-issues
// are all closed are closed in their repositories, and the report names per repository what was delivered and what
// waits, and each Feature. The leaves in flight are the frontier of `frontier.mts`.
//
// Events (profile deliver@2), one run file as an Objective run of the loop writes it: every event carries
// `deliver.objective`; the task `objective` holds `task.started`, per leaf step.started `leaf` (`deliver`: repo, issue,
// title) and step.finished `leaf` (the reason as the step text; `deliver`: repo, issue, outcome, class, pr, refused),
// `progress` and `task.finished` with the report. The events of a leaf flow are those of its repository: they carry
// `deliver.repo`, and their task ids are `<owner>/<repo>:issue-<n>` (`objectiveStream`, `unitEvents`).
import path from 'node:path';
import { runOrigin } from '../../deliver/scripts/event-dir.mts';
import type { Tone } from '../../deliver/scripts/events.mts';
import { type RunEvent, readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { UsageError } from '../../deliver/scripts/gates/result.mts';
import {
  type IssueRef,
  type ObjectivePlan,
  type PlanLeaf,
  isKind,
  objectivePlan,
  parseObjective,
} from '../../deliver/scripts/objective.mts';
import { objectiveStream, unitEvents } from '../../deliver/scripts/objective-report.mts';
import type { Item, Tracker } from '../../deliver/scripts/tracker.mts';
import {
  type FeatureState,
  type LeafRef,
  type Taken,
  closeFeature,
  fieldsOf,
  frontier,
  keyOf,
  oneWait,
  withClose,
} from './frontier.mts';
import {
  type Action,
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
import type { Delivered } from './tree.mts';

/** What the lead executes next: an action of the leaf in flight, a wait for it, or `end`. */
export type ObjectiveAction =
  | Exclude<Action, { do: 'end' }>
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

export type ObjectiveRepository = {
  repo: string;
  /** The leaves this run started that are delivered. */
  delivered: Delivered[];
  waiting: Waiting[];
  features: ObjectiveFeature[];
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
};

/** The input of the Objective step: what `leafStep` takes for every leaf, and the Objective. */
export type ObjectiveInput = Omit<
  LeafInput,
  'issue' | 'tracker' | 'trackerAt' | 'view' | 'gates' | 'merging' | 'progress' | 'runDir'
> & {
  /** The tracker of the lead's checkout: it reads the plan of the Objective. */
  tracker: Tracker;
  /** The tracker of a repository for pull requests into `base`. */
  trackerOf: (repo: string, base: string) => Tracker | Promise<Tracker>;
  /** `<owner>/<repo>#<nr>` of the Objective. */
  ref: string;
  /** The project config of the lead's checkout: it holds for every repository. */
  config?: ProjectConfig;
  /** The gates of the leaf flow; `guard` and `merge-approved` get `--repo` of the leaf appended. */
  leafGates?: Partial<LeafGates>;
};

const RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TASK = 'objective';
const HANDOVER = 'handed over (agent:handover): a person decides';
const MERGED_OPEN = 'merged, the issue is still open';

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
    tracker: _own,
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
    parallel: 1,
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

  /** The next ready leaf of the plan that this run has not taken, as the tracker says now. */
  const next = (): (LeafRef & { title: string }) | undefined => {
    if (stale) {
      current = objectivePlan(ref, tracker);
      stale = false;
    }
    for (const leaf of planLeaves(current)) {
      if (!leaf.ready || held.has(keyOf(leaf))) continue;
      const repo = canonical(leaf.repo);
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

  /** The plan has gaps: the run ends before any start. */
  const gaps = leaves.takes().length === 0 ? current.gaps : [];
  if (gaps.length === 0) {
    progress();
    const results = leaves.route(result);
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
      const actions = leaves.inFlight().map((taken) => asked.get(keyOf(taken))!);
      const start = actions.find((action) => action.do === 'start-worker');
      if (start) return withClose(start, result, all);
      if (actions.length === 0 && refused() === undefined) {
        const picked = next();
        if (picked) {
          take(picked);
          skip.add(keyOf(picked));
          continue;
        }
      }
      if (actions.length > 0)
        return withClose(
          oneWait(actions.filter((action) => action.do === 'wait-any')),
          result,
          all,
        );
      break;
    }
    if (stale) current = objectivePlan(ref, tracker);
  }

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
        repositories.set(key, { repo: name, delivered: [], waiting: [], features: [] });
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
      of(repo).waiting.push(
        d.outcome === 'merged'
          ? { ...leaf, reason: MERGED_OPEN }
          : { ...leaf, ...(d.class ? { class: d.class as EndClass } : {}), reason },
      );
    }
    const refusal = refused();
    for (const leaf of planLeaves(current)) {
      const repo = trackers.has(leaf.repo.toLowerCase()) ? canonical(leaf.repo) : leaf.repo;
      if (taken.has(keyOf({ repo, number: leaf.number }))) continue;
      const known = held.get(keyOf(leaf));
      of(repo).waiting.push(
        known ?? {
          repo,
          number: leaf.number,
          reason: !leaf.ready
            ? leaf.reasons.join(', ')
            : gaps.length > 0
              ? 'not started: the plan has gaps'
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
            (waiting > 0
              ? `nothing of ${ref} is ready: ${waiting} held`
              : `no open PBI or Bug of ${ref}`)),
      partlyReleased: openFeatures.length > 0 && openFeatures.every((f) => f.deferred === true),
      ...(gaps.length > 0 && { gaps }),
      repositories: list,
      ...(stillOpen.length > 0 && { open: stillOpen }),
    };
  }
}
