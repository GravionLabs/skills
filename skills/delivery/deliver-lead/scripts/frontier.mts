// The frontier of a run of several leaves (#1405): the leaves a lead took and keeps in flight, each named by its
// repository and number. The tree flow (tree.mts) uses it with its one repository; the Objective step brings several.
// It reads its state from the events it is given and keeps none of its own: a repeated call with the same result
// returns the same action. It never reads the run file itself; the caller reloads its events after a leaf flow wrote.
//
// What lives here: the takes of a run (its `leaf` steps), the call of the leaf flow (`leafStep`) of a taken leaf with
// the tracker and `LeafInput` the caller gives for the leaf's repository, the routing of a result to the leaf that owns
// its handle (a start answer by name and repository, a `timeout` to every waiting leaf, an unknown handle throws), the
// wait for a running worker no result concerns, the one wait for all leaves, `close`, the merge rule per repository (no
// leaf starts its merge while another leaf of the same repository is merging), and closing the Features whose
// sub-issues are all closed.
import type { RunEvent } from '../../deliver/scripts/gates/limits.mts';
import { isKind } from '../../deliver/scripts/objective.mts';
import type { TrackedIssue, Tracker } from '../../deliver/scripts/tracker.mts';
import {
  type Action,
  type LeafInput,
  SESSION_BUDGET_S,
  type StepResult,
  isMerging,
  leafStep,
  openWorker,
} from './leaf.mts';

/** A leaf of a run: its repository `<owner>/<repo>` and its issue number. */
export type LeafRef = { repo: string; number: number };

/** A leaf this run took, from its step `leaf`: `finished` once its leaf flow ended. */
export type Taken = LeafRef & { title: string; started: RunEvent; finished?: RunEvent };

/** A Feature at the end of a run: whether it is closed, and why (not). */
export type FeatureState = { number: number; title: string; closed: boolean; reason: string };

/** The outcome of the previous verb; `repo`, when the host names it, picks the leaf a start answer belongs to. */
export type FrontierResult = StepResult & { repo?: string };

type Wait = Extract<Action, { do: 'wait-any' }>;
type Body = Record<string, unknown>;

export const fieldsOf = (event: RunEvent | undefined, key: string): Body =>
  (event?.[key] && typeof event[key] === 'object' ? event[key] : {}) as Body;
export const stepName = (event: RunEvent): string => String(fieldsOf(event, 'step').name ?? '');
export const seqOf = (event: RunEvent | undefined): number => Number(event?.seq) || 0;
/** Text for a reason: one line, no code span or marker, at most 300 characters. */
export const oneLine = (text: string): string =>
  text
    .replace(/[\u0000-\u001f\u007f-\u009f`<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);

/** Whether two `<owner>/<repo>` name the same repository. */
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The key of a leaf in the maps of a run: its repository and number. */
export const keyOf = ({ repo, number }: LeafRef): string => `${repo.toLowerCase()}#${number}`;

export type FrontierInput = {
  /** The events of the run, kept current by the caller (`reload`). */
  events: RunEvent[];
  /** The task whose `leaf` steps are the takes of the run. */
  task: string;
  /** The most leaves in flight (`deliver.parallel`). */
  parallel: number;
  /** The clock of the waits, in milliseconds. */
  now: () => number;
  /** The session budget of one worker in seconds; default `SESSION_BUDGET_S`. */
  sessionSeconds?: number;
  /**
   * What `leafStep` takes for a leaf: the tracker and `LeafInput` of the leaf's repository. With `view` the events of
   * the leaf are read from it (a run of several repositories); without it from `events`.
   */
  leafInput: (leaf: LeafRef) => Omit<LeafInput, 'issue' | 'result' | 'merging'>;
  /** Reads the events again: `leafStep` writes the run file too. */
  reload: () => void;
};

export type Frontier = ReturnType<typeof frontier>;

/** The frontier of a run over the events the caller gives. */
export function frontier(input: FrontierInput) {
  const { events, task, parallel, now } = input;

  /** The events of a leaf's repository, with the task ids `issue-<n>` the leaf flow reads. */
  const eventsOf = (leaf: LeafRef): RunEvent[] => input.leafInput(leaf).view?.read() ?? events;

  /** The leaves this run took, the newest take of each, in the order of their first one. */
  const takes = (): Taken[] => {
    const found = new Map<string, Taken>();
    const steps = events.filter((event) => event.task === task);
    const ofType = (type: string) => steps.filter((event) => event.type === type);
    for (const event of ofType('step.started').concat(ofType('step.finished'))) {
      if (stepName(event) !== 'leaf') continue;
      const d = fieldsOf(event, 'deliver');
      const leaf = { repo: String(d.repo ?? ''), number: Number(d.issue) };
      if (event.type === 'step.started')
        found.set(keyOf(leaf), { ...leaf, title: String(d.title ?? ''), started: event });
      else {
        const taken = found.get(keyOf(leaf));
        if (taken && seqOf(event) > seqOf(taken.started)) taken.finished = event;
      }
    }
    return [...found.values()];
  };

  const inFlight = () => takes().filter((taken) => !taken.finished);

  /** No call of the leaf flow since the take. */
  const isFirst = (taken: Taken) =>
    !eventsOf(taken).some(
      (event) => event.task === `issue-${taken.number}` && seqOf(event) > seqOf(taken.started),
    );

  /** One leaf in flight at `parallel` 1: every result is its own. */
  const single = () => parallel === 1 && inFlight().length === 1;

  /** Another leaf in flight of the same repository whose merge step has not ended: its number. */
  const merging = (leaf: LeafRef): number | undefined =>
    inFlight().find(
      (other) =>
        sameRepo(other.repo, leaf.repo) &&
        other.number !== leaf.number &&
        isMerging(eventsOf(other), other.number),
    )?.number;

  /**
   * The next call of the leaf flow of a leaf in flight. The first call after its take gets no result (that one
   * belongs to another leaf): it is the start of the leaf, which reads the tracker.
   */
  const drive = async (taken: Taken, given: StepResult | undefined): Promise<Action> => {
    const action = await leafStep({
      ...input.leafInput(taken),
      issue: taken.number,
      result: isFirst(taken) ? undefined : given,
      merging: () => merging(taken),
    });
    input.reload();
    return action;
  };

  /**
   * Which leaf in flight gets which result, by `keyOf`. A `single` leaf: that one, whatever the result says. Else by
   * the handle; throws for a handle no leaf of the run owns and no open start can take.
   */
  const route = (given: FrontierResult | undefined): Map<string, StepResult> => {
    const flights = inFlight();
    const found = new Map<string, StepResult>();
    if (!given) return found;
    if (single()) return found.set(keyOf(flights[0]!), given);
    const { handle } = given;
    const owner = events.find(
      (event) =>
        event.type === 'deliver.worker' &&
        handle !== undefined &&
        fieldsOf(event, 'deliver').handle === handle,
    );
    const unknown = () => new Error(`result for an unknown handle: ${oneLine(String(handle))}`);
    if (given.state === 'timeout') {
      if (handle !== undefined && !owner) throw unknown();
      // every leaf decides by its own clock
      for (const leaf of flights) {
        const worker = openWorker(eventsOf(leaf), leaf.number);
        if (worker?.handle) found.set(keyOf(leaf), { handle: worker.handle, state: 'timeout' });
      }
      return found;
    }
    if (given.state === undefined && given.report === undefined) {
      const starting = flights.flatMap((leaf) => {
        const worker = openWorker(eventsOf(leaf), leaf.number);
        return worker && !worker.handle ? [{ leaf, name: worker.name }] : [];
      });
      // a handle a leaf owns is a repeated answer of that leaf, also when another leaf waits for a start of the same
      // name (the same number in two repositories); else the name (and the repository, when named) says which start
      // it answers
      const to = owner
        ? undefined
        : (starting.find(
            ({ leaf, name }) =>
              name === given.name && (given.repo === undefined || sameRepo(leaf.repo, given.repo)),
          ) ?? starting[0]);
      if (to) return found.set(keyOf(to.leaf), given);
    }
    if (owner) return found.set(keyOf(ownerOf(owner, flights)), given);
    // a refusal repeated after its leaf ended names no handle
    if (handle !== undefined) throw unknown();
    return found;
  };

  /** The wait for a running worker no result concerns: from the events, as its leaf flow would end a late one. */
  const running = (taken: Taken): Wait | undefined => {
    if (single() || isFirst(taken)) return undefined;
    const worker = openWorker(eventsOf(taken), taken.number);
    if (!worker?.handle) return undefined;
    const left = (input.sessionSeconds ?? SESSION_BUDGET_S) - (now() - worker.since!) / 1000;
    return { do: 'wait-any', handles: [worker.handle], timeout: Math.max(60, Math.ceil(left)) };
  };

  /** The leaves in flight not asked yet, a merging leaf first: the end of its merge lets the next one start. */
  const due = (asked: ReadonlySet<string>): Taken[] =>
    inFlight()
      .filter((taken) => !asked.has(keyOf(taken)))
      .sort(
        (a, b) =>
          Number(isMerging(eventsOf(b), b.number)) - Number(isMerging(eventsOf(a), a.number)),
      );

  /** The action of a leaf in flight for the routed results: the wait of a running worker, else its leaf flow. */
  const ask = async (taken: Taken, results: Map<string, StepResult>): Promise<Action> => {
    const given = results.get(keyOf(taken));
    return (!given && running(taken)) || (await drive(taken, given));
  };

  /** The last `task.finished` of a leaf's leaf flow. */
  const finishedTask = (leaf: LeafRef): RunEvent | undefined =>
    eventsOf(leaf)
      .filter((event) => event.task === `issue-${leaf.number}` && event.type === 'task.finished')
      .at(-1);

  return { takes, inFlight, isFirst, single, drive, route, running, due, ask, finishedTask };
}

/** The leaf a `deliver.worker` event belongs to: the take of its number and repository (any, when it names none). */
function ownerOf(worker: RunEvent, flights: Taken[]): LeafRef {
  const d = fieldsOf(worker, 'deliver');
  const number = Number(d.issue);
  const repo = typeof d.repo === 'string' ? d.repo : undefined;
  return (
    flights.find((t) => t.number === number && (repo === undefined || sameRepo(t.repo, repo))) ?? {
      repo: repo ?? '',
      number,
    }
  );
}

/**
 * The action with the worker whose report `result` carries, once a leaf flow closed it (`deliver.closed`, written by
 * `leafStep`): a repeated call of the same result returns the same `close`.
 */
export function withClose<T extends { close?: string[] }>(
  action: T,
  result: StepResult | undefined,
  events: RunEvent[],
): T {
  const handle = result?.state === 'done' ? result.handle : undefined;
  const closed =
    handle !== undefined &&
    events.some(
      (event) => event.type === 'deliver.closed' && fieldsOf(event, 'deliver').handle === handle,
    );
  return closed ? { ...action, close: [handle] } : action;
}

/** One wait for all leaves in flight: every handle, the shortest timeout. */
export function oneWait(waits: Wait[]): Wait {
  if (waits.length === 1) return waits[0]!;
  const why = waits.flatMap((wait) => wait.why ?? []).join('; ');
  return {
    do: 'wait-any',
    handles: waits.flatMap((wait) => wait.handles),
    timeout: Math.min(...waits.map((wait) => wait.timeout)),
    ...(why && { why }),
  };
}

/**
 * The Features of `tracker`'s repository (never an Epic) above `leaves`, `root` when it is one and the Features of an
 * Epic `root`, each closed here when that is due (#1260).
 */
export function features(
  tracker: Tracker,
  root: TrackedIssue | undefined,
  leaves: LeafRef[],
): FeatureState[] {
  const found = new Map<number, TrackedIssue>();
  const add = (issue: TrackedIssue | undefined) => {
    if (issue && sameRepo(issue.repo, tracker.repo) && isKind(issue, 'feature'))
      found.set(issue.number, issue);
  };
  add(root);
  if (root && isKind(root, 'epic')) tracker.subIssues(root).forEach(add);
  for (const { repo, number } of leaves) add(tracker.parent({ repo, number }));
  return [...found.values()].map((feature) => ({
    number: feature.number,
    title: feature.title,
    ...closeFeature(tracker, feature),
  }));
}

/**
 * Closes a Feature whose sub-issues are all closed; a closed one is left as it is. A failed read or write is named and
 * never ends the run.
 */
export function closeFeature(
  tracker: Tracker,
  feature: TrackedIssue,
): Pick<FeatureState, 'closed' | 'reason'> {
  const open = (reason: string) => ({ closed: false, reason });
  if (feature.state === 'closed') return { closed: true, reason: 'closed' };
  try {
    const below = tracker.subIssues(feature);
    if (below.length === 0) return open('open: it has no sub-issue');
    const left = below.filter((issue) => issue.state !== 'closed');
    if (left.length > 0) {
      const names = left.map((i) =>
        sameRepo(i.repo, tracker.repo) ? `#${i.number}` : `${i.repo}#${i.number}`,
      );
      return open(`open sub-issues: ${names.join(', ')}`);
    }
    const { number: id, title, url, labels, body } = feature;
    tracker.closeIssue({ id, title, url, labels, body });
    return { closed: true, reason: 'closed by the tree flow: all its sub-issues are closed' };
  } catch (error) {
    return open(`not closed: ${oneLine(String((error as Error)?.message ?? error))}`);
  }
}
