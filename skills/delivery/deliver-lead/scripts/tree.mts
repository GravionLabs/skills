// The tree flow of deliver-lead (ADR 0012): one lead for a Feature, Epic or milestone. It drives the leaf flow
// (`leafStep`) of up to `deliver.parallel` leaves itself, in this process, under the run id of the tree and one call at
// a time (the run file has one writer). `treeStep` returns the action of a leaf unchanged, or one `wait-any` for all of
// them. With one leaf in flight at `deliver.parallel` 1 each result goes to it; else a result goes to the leaf that owns
// its handle (`deliver.worker`), a start answer to the leaf whose start is open, a `timeout` to every waiting leaf; any
// other unknown handle throws. No merge starts while another leaf is merging. The `end` of a leaf goes into the tree
// report, then the gate `next-issue` is asked again. `treeStep` is stateless and holds no list of leaves. A milestone
// whose tree is done runs `release-gate` once per run.
//
// Events (profile deliver@2), the task `tree` only: `task.started`; per leaf
// step.started `leaf` (`deliver`: repo, issue, title) and step.finished `leaf` (the reason as the step text,
// `deliver`: repo, issue, outcome, class, pr, refused); `progress` (`done`: leaves this run took that ended, `total`:
// leaves of the tree, read again on every call) at the start and whenever a count changes; step `release-gate`;
// `task.finished` with the report in `deliver.report`. The task `issue-<n>` and its workers are written by `leafStep` alone.
// A new run starts from the tracker (#1312): the first call of a leaf is its start (`leafStep`), and `next-issue` holds
// a leaf labelled `agent:handover`.
import { nextIssue } from '../../deliver/scripts/gates/next-issue.mts';
import { releaseGate } from '../../deliver/scripts/gates/release-gate.mts';
import { type RunEvent, readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { UsageError } from '../../deliver/scripts/gates/result.mts';
import { runOrigin } from '../../deliver/scripts/event-dir.mts';
import { isKind } from '../../deliver/scripts/objective.mts';
import type { Leaf, TrackedIssue, Tracker } from '../../deliver/scripts/tracker.mts';
import {
  type Action,
  BACKOFF_S,
  type EndClass,
  type LeafGates,
  type LeafInput,
  type LeftOpen,
  type ProjectConfig,
  SESSION_BUDGET_S,
  type StepResult,
  eventWriter,
  finishRun,
  isMerging,
  leafStep,
  leftOpen,
  openWorker,
  runFolder,
} from './leaf.mts';

/** What the lead executes next: an action of a leaf in flight, a wait for them, or `end`. */
export type TreeAction =
  | Exclude<Action, { do: 'end' }>
  | { do: 'end'; report: TreeReport; close?: string[] };

/** A leaf of the tree, as the report names it. */
type Named = { repo: string; number: number; title: string };

/** A leaf that is not delivered, and why; `class` when its leaf flow ended in this run. */
export type Held = Named & { reason: string; class?: EndClass };

/** A delivered leaf: its pull request and the reason of its leaf flow, when this run delivered it. */
export type Delivered = Named & { pr?: string; reason?: string };

/** A Feature of the tree at the end: whether it is closed, and why (not). */
export type FeatureState = { number: number; title: string; closed: boolean; reason: string };

export type TreeReport = {
  ref: string;
  /** `done`: no leaf of the tree is open. */
  outcome: 'done' | 'held';
  reason: string;
  /** The leaves this run started that are delivered. */
  delivered: Delivered[];
  waiting: Held[];
  /** The Feature led, the Features of an Epic, and those above the leaves this run started. */
  features: FeatureState[];
  /** The workers of this run whose terminal is still open (failed, blocked or handed over); absent when none. */
  open?: LeftOpen[];
  /** `report.md` of the run: the path the lead names in its final message (#1367). */
  runReport?: string;
  /**
   * The retro is on for this run (#1368): the lead runs this command as the skill `retro` after the release gate and
   * names the comment it posted. Absent when the retro is off.
   */
  retro?: { command: string };
  /** A milestone whose tree is done: the word of `release-gate`. */
  release?: {
    result: string;
    reason: string;
    /** The retro comment, when there is one. */
    retro?: string;
    /** No retro yet: the command a person runs (named, not run). */
    retroCommand?: string;
  };
};

export type TreeGates = { nextIssue: typeof nextIssue; releaseGate: typeof releaseGate };

/** The input of the tree: what `leafStep` takes for every leaf, and the tree itself. */
export type TreeInput = Omit<LeafInput, 'issue' | 'config' | 'gates'> & {
  /** The tracker of the lead's checkout; for a milestone its selection is that milestone (`release-gate`). */
  tracker: Tracker;
  /** The number of a Feature or Epic, or a milestone `M<nnn>`. */
  ref: string;
  /** The project config of the lead's checkout; `deliver.parallel`: the most leaves in flight (default 1). */
  config?: ProjectConfig & { deliver?: { parallel?: unknown; retro?: unknown } };
  /** `--retro`: run the retro at the end of this run, whatever `deliver.retro` says. */
  retro?: boolean;
  gates?: Partial<TreeGates>;
  /** The gates of the leaf flow. */
  leafGates?: Partial<LeafGates>;
};

export const RETRO_MODES = ['off', 'milestone', 'always'] as const;
export type RetroMode = (typeof RETRO_MODES)[number];

/**
 * When the tree run ends with a retro (#1368): the flag `--retro` wins, then `deliver.retro` (the strings `off`,
 * `milestone`, `always`; the object of the `deliver` loop leaves the default), else `milestone`. Throws a UsageError
 * for another string.
 */
export function retroMode(flag: boolean | undefined, setting: unknown): RetroMode {
  if (flag) return 'always';
  if (typeof setting !== 'string') return 'milestone';
  if (!(RETRO_MODES as readonly string[]).includes(setting))
    throw new UsageError(`deliver.retro is one of ${RETRO_MODES.join(', ')}: ${oneLine(setting)}`);
  return setting as RetroMode;
}

export const MILESTONE = /^M\d+(\.\d+)*( [^\u0000-\u001f\u007f`]*)?$/;
const RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TREE = 'tree';

type Body = Record<string, unknown>;
const fieldsOf = (event: RunEvent | undefined, key: string): Body =>
  (event?.[key] && typeof event[key] === 'object' ? event[key] : {}) as Body;
const stepName = (event: RunEvent): string => String(fieldsOf(event, 'step').name ?? '');
const seqOf = (event: RunEvent | undefined): number => Number(event?.seq) || 0;
const oneLine = (text: string): string =>
  text
    .replace(/[\u0000-\u001f\u007f-\u009f`<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);

/** A leaf this run took, from its step `leaf`: `finished` once its leaf flow ended. */
type Taken = { issue: number; title: string; started: RunEvent; finished?: RunEvent };

/**
 * One step of the tree flow: the next action for the tree below `ref` in `run`. Throws for wrong input (the CLI
 * reports `usage`).
 */
export async function treeStep(input: TreeInput): Promise<TreeAction> {
  const action = await treeOnce(input);
  // the run ends with its tree: `run.finished` names the lead's own session and usage (#1365)
  if (action.do === 'end') {
    const runReport = finishRun(input, action.report.outcome === 'done', action.report.reason);
    if (runReport) action.report = { ...action.report, runReport };
  }
  return action;
}

async function treeOnce(input: TreeInput): Promise<TreeAction> {
  const { tracker, ref, run, result } = input;
  const number = /^[1-9]\d*$/.test(ref) ? Number(ref) : undefined;
  if (number === undefined && !MILESTONE.test(ref))
    throw new UsageError(`no issue number or milestone M<nnn>: ${ref}`);
  if (!RUN.test(run)) throw new UsageError(`no run id: ${run}`);
  if (!input.events)
    throw new UsageError('no events directory: set AGENT_EVENTS_DIR (the events are the state)');
  const config = input.config ?? {};
  const parallel = Number(config.deliver?.parallel ?? 1);
  if (!Number.isInteger(parallel) || parallel < 1)
    throw new UsageError('deliver.parallel needs a whole number from 1');
  const mode = retroMode(input.retro, config.deliver?.retro);
  const gates: TreeGates = { nextIssue, releaseGate, ...input.gates };
  const now = input.now ?? Date.now;
  const cwd = input.cwd ?? process.cwd();
  const repo = tracker.repo;
  const root = number === undefined ? undefined : tracker.issue({ repo, number });
  // an Objective adds the order across repositories, which this flow does not cover (#1143)
  if (root && isKind(root, 'objective'))
    throw new UsageError(`#${number} is an Objective: not covered by the tree flow`);
  if (number !== undefined && (!root || !(isKind(root, 'feature') || isKind(root, 'epic'))))
    throw new UsageError(`#${number} is no Feature or Epic of ${repo}`);

  const all = readRunEvents(input.events, run) ?? [];
  const emit = eventWriter(input.events, run, all, now);
  const ofTask = (task: string, type: string) =>
    all.filter((event) => event.task === task && event.type === type);
  const first = ofTask(TREE, 'task.started')[0];
  if (first && fieldsOf(first, 'deliver').ref !== ref)
    throw new UsageError(`run ${run} leads ${String(fieldsOf(first, 'deliver').ref)}, not ${ref}`);
  if (!first && number === undefined && !tracker.leaves(ref))
    throw new UsageError(`${ref} is no milestone of ${repo}`);
  const subject = root
    ? tracker.itemSubject({
        id: root.number,
        title: root.title,
        url: root.url,
        labels: [],
        body: '',
      })
    : tracker.subject();
  if (!all.some((event) => event.type === 'run.started'))
    emit('run.started', { profiles: ['deliver@2'], origin: runOrigin(cwd), subject });
  if (!first) emit('task.started', { task: TREE, subject, deliver: { repo, ref } });

  const ended = ofTask(TREE, 'task.finished').at(-1);
  if (ended)
    return withClose({ do: 'end', report: fieldsOf(ended, 'deliver').report as TreeReport });

  /** The leaves this run took, the newest take of each, in the order of their first one. */
  const takes = (): Taken[] => {
    const found = new Map<number, Taken>();
    for (const event of ofTask(TREE, 'step.started').concat(ofTask(TREE, 'step.finished'))) {
      if (stepName(event) !== 'leaf') continue;
      const d = fieldsOf(event, 'deliver');
      const issue = Number(d.issue);
      if (event.type === 'step.started')
        found.set(issue, { issue, title: String(d.title ?? ''), started: event });
      else {
        const taken = found.get(issue);
        if (taken && seqOf(event) > seqOf(taken.started)) taken.finished = event;
      }
    }
    return [...found.values()];
  };

  /** What the tracker says about a leaf now. */
  const stateOf = (issue: number): 'delivered' | 'merged' | 'dropped' | 'open' => {
    const found = tracker.issue({ repo, number: issue });
    if (found?.state === 'closed')
      return ['not_planned', 'duplicate'].includes(found.stateReason ?? '')
        ? 'dropped'
        : 'delivered';
    return mergedPull(issue, found?.title) ? 'merged' : 'open';
  };
  const mergedPull = (issue: number, title = '') =>
    tracker.mergedPullOf({ id: issue, title, url: '', labels: [], body: '' });

  const take = (issue: number, title: string) =>
    emit('step.started', {
      task: TREE,
      step: { name: 'leaf', text: `the leaf flow of #${issue}` },
      deliver: { repo, issue, title },
    });

  /** The end of a leaf flow, as the tree keeps it: its reason word for word. */
  const record = (issue: number, outcome: 'merged' | 'ended', reason: string, extra: Body = {}) =>
    emit(
      'step.finished',
      {
        task: TREE,
        step: { name: 'leaf', text: reason },
        deliver: { repo, issue, outcome, ...extra },
      },
      outcome === 'merged' ? 'success' : 'warning',
    );

  /** `leafStep` writes the run file too: the events are read again after it. */
  const reload = () => all.splice(0, all.length, ...(readRunEvents(input.events!, run) ?? []));

  /**
   * The next call of the leaf flow of a leaf in flight. The first call after its take gets no result (that one
   * belongs to another leaf): it is the start of the leaf, which reads the tracker.
   */
  const drive = async (taken: Taken, given: StepResult | undefined): Promise<Action> => {
    const { issue } = taken;
    const { ref: _ref, gates: _gates, leafGates, result: _result, ...shared } = input;
    const action = await leafStep({
      ...shared,
      issue,
      gates: leafGates,
      result: isFirst(taken) ? undefined : given,
      merging: () =>
        inFlight().find((other) => other.issue !== issue && isMerging(all, other.issue))?.issue,
    });
    reload();
    return action;
  };

  const inFlight = () => takes().filter((taken) => !taken.finished);
  /** No call of the leaf flow since the take. */
  const isFirst = ({ issue, started }: Taken) =>
    !all.some((event) => event.task === `issue-${issue}` && seqOf(event) > seqOf(started));
  /** Merged and still open (merged by someone else, or a failed close): never started, held in the report. */
  const merged: Held[] = [];
  /** The leaves this run took: none is taken a second time. */
  const skip = new Set<number>(takes().map((taken) => taken.issue));
  const same = (other: string | undefined) => (other ?? repo).toLowerCase() === repo.toLowerCase();
  /** The tracker as `next-issue` reads it, without the leaves this lead has taken already. */
  const view: Parameters<typeof nextIssue>[0]['tracker'] = {
    repo,
    leaves: (of) =>
      tracker
        .leaves(of)
        ?.filter((leaf) => !(same(leaf.repo) && skip.has(leaf.id)))
        .map((leaf: Leaf) => {
          const held = !same(leaf.repo)
            ? 'in another repository: not delivered by this tree'
            : leaf.labels.includes('agent:handover')
              ? 'handed over (agent:handover): a person decides'
              : undefined;
          return held ? { ...leaf, held: leaf.held ?? held } : leaf;
        }),
    waitReason: (item) => tracker.waitReason(item),
  };
  /** The next ready leaf that is not merged yet, and every held one, as the tracker says now. */
  const next = () => {
    for (;;) {
      const { evidence } = gates.nextIssue({ tracker: view, ref });
      const found = evidence.issue as (Named & { tier: string }) | null;
      if (!found) return { found: undefined, waiting: (evidence.waiting ?? []) as Held[] };
      if (!mergedPull(found.number, found.title)) return { found, waiting: [] as Held[] };
      const { tier: _, ...leaf } = found;
      merged.push({ ...leaf, reason: 'merged, the issue is still open' });
      skip.add(found.number);
    }
  };

  /** A start the host refused: the next one would be refused as well, so no further leaf starts. */
  const refused = (): string | undefined => {
    const found = takes().find((taken) => fieldsOf(taken.finished, 'deliver').refused === true);
    return found && String(fieldsOf(found.finished, 'step').text);
  };

  /** One leaf in flight at `deliver.parallel` 1: every result is its own. */
  const single = () => parallel === 1 && inFlight().length === 1;

  /**
   * Which leaf in flight gets which result. A `single` leaf: that one, whatever the result says.
   * Else by the handle; throws for a handle no leaf of the run owns and no open start can take.
   */
  const route = (given: StepResult | undefined): Map<number, StepResult> => {
    const flights = inFlight();
    const found = new Map<number, StepResult>();
    if (!given) return found;
    if (single()) return found.set(flights[0]!.issue, given);
    const { handle } = given;
    const owner = all.find(
      (event) =>
        event.type === 'deliver.worker' &&
        handle !== undefined &&
        fieldsOf(event, 'deliver').handle === handle,
    );
    const unknown = () => new Error(`result for an unknown handle: ${oneLine(String(handle))}`);
    if (given.state === 'timeout') {
      if (handle !== undefined && !owner) throw unknown();
      // every leaf decides by its own clock
      for (const { issue } of flights) {
        const worker = openWorker(all, issue);
        if (worker?.handle) found.set(issue, { handle: worker.handle, state: 'timeout' });
      }
      return found;
    }
    if (given.state === undefined && given.report === undefined) {
      const starting = flights.flatMap(({ issue }) => {
        const worker = openWorker(all, issue);
        return worker && !worker.handle ? [{ issue, name: worker.name }] : [];
      });
      // the name says which start it answers; without one, a known handle is a repeated answer
      const to =
        starting.find(({ name }) => name === given.name) ?? (owner ? undefined : starting[0]);
      if (to) return found.set(to.issue, given);
    }
    if (owner) return found.set(Number(fieldsOf(owner, 'deliver').issue), given);
    // a refusal repeated after its leaf ended names no handle
    if (handle !== undefined) throw unknown();
    return found;
  };

  /** The wait for a running worker no result concerns: from the events, as its leaf flow would end a late one. */
  const running = (taken: Taken): Action | undefined => {
    if (single() || isFirst(taken)) return undefined;
    const worker = openWorker(all, taken.issue);
    if (!worker?.handle) return undefined;
    const left = (input.sessionSeconds ?? SESSION_BUDGET_S) - (now() - worker.since!) / 1000;
    return { do: 'wait-any', handles: [worker.handle], timeout: Math.max(60, Math.ceil(left)) };
  };

  /**
   * The core `progress` event (#1363): `done` leaves this run took that ended, `total` the leaves of the tree now
   * (read again on every call: a tree that grows carries the new value). Written only when a count changed.
   */
  const progress = () => {
    const ids = new Set(takes().map((taken) => taken.issue));
    for (const leaf of tracker.leaves(ref) ?? []) if (same(leaf.repo)) ids.add(leaf.id);
    const done = takes().filter((taken) => taken.finished).length;
    const last = all
      .filter((event) => event.type === 'progress' && event.task === undefined)
      .at(-1);
    if (last?.done === done && last?.total === ids.size) return;
    emit('progress', { done, total: ids.size, label: 'PBIs' });
  };

  progress();
  const results = route(result);
  /** The action of each leaf this call asked: no leaf is asked twice. */
  const asked = new Map<number, Exclude<Action, { do: 'end' }>>();
  let waiting: Held[] = [];
  for (;;) {
    // a merging leaf goes first: the end of its merge lets the next one start in this call
    const due = inFlight()
      .filter((taken) => !asked.has(taken.issue))
      .sort((a, b) => Number(isMerging(all, b.issue)) - Number(isMerging(all, a.issue)));
    for (const leaf of due) {
      const given = results.get(leaf.issue);
      const action = (!given && running(leaf)) || (await drive(leaf, given));
      if (action.do !== 'end') {
        asked.set(leaf.issue, action);
        continue;
      }
      const { outcome, reason, pr, class: endClass } = action.report;
      const finished = all
        .filter((event) => event.task === `issue-${leaf.issue}` && event.type === 'task.finished')
        .at(-1);
      record(leaf.issue, outcome, reason, {
        ...(endClass && { class: endClass }),
        ...(pr && { pr }),
        ...(fieldsOf(finished, 'deliver').refused === true && { refused: true }),
      });
    }
    progress();
    const actions = inFlight().map((taken) => asked.get(taken.issue)!);
    // the first open start in the order of the takes (as `route` answers them), before any wait
    const start = actions.find((action) => action.do === 'start-worker');
    if (start) return withClose(start);
    if (actions.length < parallel && refused() === undefined) {
      const picked = next();
      if (picked.found) {
        take(picked.found.number, picked.found.title);
        skip.add(picked.found.number);
        continue;
      }
      waiting = picked.waiting;
    }
    if (actions.length > 0)
      return withClose(oneWait(actions.filter((action) => action.do === 'wait-any')));
    break;
  }

  const open = new Set(
    (tracker.leaves(ref) ?? []).filter((leaf) => same(leaf.repo)).map((leaf) => leaf.id),
  );
  const delivered: Delivered[] = [];
  for (const { issue, title, finished } of takes()) {
    const d = fieldsOf(finished, 'deliver');
    const reason = String(fieldsOf(finished, 'step').text ?? '');
    const leaf = { repo, number: issue, title };
    if (d.outcome === 'merged') {
      if (!open.has(issue))
        delivered.push({ ...leaf, ...(d.pr ? { pr: String(d.pr) } : {}), reason });
      else if (!merged.some((other) => other.number === issue && same(other.repo)))
        merged.push({ ...leaf, reason: 'merged, the issue is still open' });
      continue;
    }
    const state = stateOf(issue);
    if (state === 'delivered') delivered.push(leaf);
    else if (state !== 'dropped')
      waiting.push({ ...leaf, ...(d.class ? { class: d.class as EndClass } : {}), reason });
  }
  waiting.push(...merged);

  const refusal = refused();
  const stillOpen = leftOpen(all, repo);
  const report: TreeReport = {
    ref,
    outcome: waiting.length ? 'held' : 'done',
    reason: refusal
      ? refusal
      : waiting.length
        ? `nothing below ${ref} is ready: ${waiting.length} held`
        : `no open PBI or Bug below ${ref}`,
    delivered,
    waiting,
    features: features(takes().map((taken) => taken.issue)),
    ...(stillOpen.length > 0 && { open: stillOpen }),
  };
  if (number === undefined && waiting.length === 0) report.release = release();
  // the retro of the run (#1368): a Feature or Epic only with `always`; a milestone from `milestone` on, once the
  // release gate ran and found no retro comment yet (retroCommand is set), or with `--retro`. off keeps the retro
  // command named in `release` (a milestone) and adds nothing for a Feature or Epic
  const milestoneRetro =
    mode !== 'off' &&
    number === undefined &&
    report.release !== undefined &&
    (report.release.retroCommand !== undefined || input.retro === true);
  if (number === undefined ? milestoneRetro : mode === 'always') {
    const target =
      number === undefined
        ? `--milestone ${/\s/.test(ref) ? JSON.stringify(ref) : ref}`
        : `--issue ${number}`;
    const folder = runFolder(cwd, run);
    report.retro = {
      command: `/retro --run ${/\s/.test(folder) ? JSON.stringify(folder) : folder} ${target} --post`,
    };
    // the lead runs it: no command is left to name
    if (report.release) delete report.release.retroCommand;
  }
  emit(
    'task.finished',
    {
      task: TREE,
      outcome: waiting.length ? 'skipped' : 'succeeded',
      text: report.reason,
      deliver: { repo, ref, report },
    },
    waiting.length ? 'warning' : 'success',
  );
  return withClose({ do: 'end', report });

  /**
   * The action with the worker whose report this call's result carries, once a leaf flow closed it (`deliver.closed`,
   * written by `leafStep`): a repeated call of the same result returns the same `close`.
   */
  function withClose<T extends TreeAction>(action: T): T {
    const handle = result?.state === 'done' ? result.handle : undefined;
    const closed =
      handle !== undefined &&
      all.some(
        (event) => event.type === 'deliver.closed' && fieldsOf(event, 'deliver').handle === handle,
      );
    return closed ? { ...action, close: [handle] } : action;
  }

  /** One wait for all leaves in flight: every handle, the shortest timeout. */
  function oneWait(waits: Extract<Action, { do: 'wait-any' }>[]): TreeAction {
    if (waits.length === 1) return waits[0]!;
    const why = waits.flatMap((wait) => wait.why ?? []).join('; ');
    return {
      do: 'wait-any',
      handles: waits.flatMap((wait) => wait.handles),
      timeout: Math.min(...waits.map((wait) => wait.timeout)),
      ...(why && { why }),
    };
  }

  /** The Features of the tree (never an Epic), each closed here when that is due (#1260). */
  function features(leaves: number[]): FeatureState[] {
    const found = new Map<number, TrackedIssue>();
    const add = (issue: TrackedIssue | undefined) => {
      if (issue && same(issue.repo) && isKind(issue, 'feature')) found.set(issue.number, issue);
    };
    add(root);
    if (root && isKind(root, 'epic')) tracker.subIssues(root).forEach(add);
    for (const leaf of leaves) add(tracker.parent({ repo, number: leaf }));
    return [...found.values()].map((feature) => ({
      number: feature.number,
      title: feature.title,
      ...closeFeature(feature),
    }));
  }

  /**
   * Closes a Feature whose sub-issues are all closed; a closed one is left as it is. A failed read or write is named
   * and never ends the run.
   */
  function closeFeature(feature: TrackedIssue): Pick<FeatureState, 'closed' | 'reason'> {
    const open = (reason: string) => ({ closed: false, reason });
    if (feature.state === 'closed') return { closed: true, reason: 'closed' };
    try {
      const below = tracker.subIssues(feature);
      if (below.length === 0) return open('open: it has no sub-issue');
      const left = below.filter((issue) => issue.state !== 'closed');
      if (left.length > 0) {
        const names = left.map((i) => (same(i.repo) ? `#${i.number}` : `${i.repo}#${i.number}`));
        return open(`open sub-issues: ${names.join(', ')}`);
      }
      const { number: id, title, url, labels, body } = feature;
      tracker.closeIssue({ id, title, url, labels, body });
      return { closed: true, reason: 'closed by the tree flow: all its sub-issues are closed' };
    } catch (error) {
      return open(`not closed: ${oneLine(String((error as Error)?.message ?? error))}`);
    }
  }

  /** `release-gate`, once per run: a later call or lead takes the result recorded in the events. */
  function release(): NonNullable<TreeReport['release']> {
    const recorded = ofTask(TREE, 'step.finished').find(
      (event) => stepName(event) === 'release-gate',
    );
    if (recorded)
      return fieldsOf(recorded, 'deliver').release as NonNullable<TreeReport['release']>;
    const gate = gates.releaseGate({ tracker, milestone: ref });
    const { retroDone, retro } = gate.evidence;
    const name = /\s/.test(ref) ? JSON.stringify(ref) : ref;
    const found = {
      result: gate.result,
      reason: gate.reason,
      ...(retro && { retro }),
      ...(retroDone === false && { retroCommand: `/retro --milestone ${name} --post` }),
    };
    emit('step.started', {
      task: TREE,
      step: { name: 'release-gate', text: `release-gate ${ref}` },
    });
    emit('step.finished', {
      task: TREE,
      step: { name: 'release-gate', text: `release-gate: ${gate.result}` },
      deliver: { repo, release: found },
    });
    return found;
  }
}
