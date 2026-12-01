// The tree flow of deliver-lead (ADR 0012): one lead for a Feature, Epic or milestone. It drives the leaf flow
// (`leafStep`) of one leaf at a time itself, in this process and under the run id of the tree: `treeStep` returns the
// action of the leaf unchanged and passes each result to the leaf in flight. The `end` of the leaf goes into the tree
// report, then the gate `next-issue` is asked again. `treeStep` is stateless and holds no list of leaves. A milestone
// whose tree is done runs `release-gate` once per run.
//
// Events (profile deliver@2), the task `tree` only: `task.started`; step.started and step.finished `resume`; per leaf
// step.started `leaf` (`deliver`: repo, issue, title) and step.finished `leaf` (the reason as the step text,
// `deliver`: repo, issue, outcome, pr, refused); step `release-gate`; `task.finished` with the report in
// `deliver.report`. The task `issue-<n>` and its workers are written by `leafStep` alone.
// Resume (`resume`, the first call of a new lead): the leaf in flight is taken again unless the tracker closed it
// without a merge, and `leafStep` resumes it; the leaves that ended before are open to `next-issue` again.
import { nextIssue } from '../../deliver/scripts/gates/next-issue.mts';
import { releaseGate } from '../../deliver/scripts/gates/release-gate.mts';
import { type RunEvent, readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { UsageError } from '../../deliver/scripts/gates/result.mts';
import { runOrigin } from '../../deliver/scripts/event-dir.mts';
import { isKind } from '../../deliver/scripts/objective.mts';
import { stageOf } from '../../deliver/scripts/stage.mts';
import type { Leaf, TrackedIssue, Tracker } from '../../deliver/scripts/tracker.mts';
import {
  type Action,
  BACKOFF_S,
  type LeafGates,
  type LeafInput,
  type ProjectConfig,
  RETRY_LIMIT_S,
  closerOf,
  eventWriter,
  leafStep,
} from './leaf.mts';

/**
 * How long the lead waits for a merged leaf that nobody else will close: the leaf flow closes what it merged before it
 * ends (#1245). Where the repository closes it, the lead waits `RETRY_LIMIT_S`.
 */
export const CLOSE_WAIT_S = 2 * 60;

/** What the lead executes next: an action of the leaf in flight, a wait for a merged leaf to close, or `end`. */
export type TreeAction = Exclude<Action, { do: 'end' }> | { do: 'end'; report: TreeReport };

/** A leaf of the tree, as the report names it. */
type Named = { repo: string; number: number; title: string };

/** A leaf that is not delivered, and why. */
export type Held = Named & { reason: string };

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
  /** The project config of the lead's checkout; `deliver.parallel` above 1 works as 1. */
  config?: ProjectConfig & { deliver?: { parallel?: unknown } };
  gates?: Partial<TreeGates>;
  /** The gates of the leaf flow. */
  leafGates?: Partial<LeafGates>;
};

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
  const { tracker, ref, run, result } = input;
  const number = /^[1-9]\d*$/.test(ref) ? Number(ref) : undefined;
  if (number === undefined && !MILESTONE.test(ref))
    throw new UsageError(`no issue number or milestone M<nnn>: ${ref}`);
  if (!RUN.test(run)) throw new UsageError(`no run id: ${run}`);
  if (!input.events)
    throw new UsageError('no events directory: set AGENT_EVENTS_DIR (the events are the state)');
  if (input.resume && result) throw new UsageError('--resume starts a new lead: no --result');
  const config = input.config ?? {};
  const parallel = Number(config.deliver?.parallel ?? 1);
  if (!Number.isInteger(parallel) || parallel < 1)
    throw new UsageError('deliver.parallel needs a whole number from 1');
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

  if (input.resume) {
    const text = 'a new lead resumes the tree from the tracker';
    emit('step.started', { task: TREE, step: { name: 'resume', text } });
    emit('step.finished', { task: TREE, step: { name: 'resume', text } });
  }
  const epoch = seqOf(
    ofTask(TREE, 'step.started')
      .filter((event) => stepName(event) === 'resume')
      .at(-1),
  );
  const ended = ofTask(TREE, 'task.finished').at(-1);
  if (ended && seqOf(ended) > epoch)
    return { do: 'end', report: fieldsOf(ended, 'deliver').report as TreeReport };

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
   * The next call of the leaf flow of the leaf in flight. The first call after its take gets no result (that one
   * belongs to the leaf before) and resumes an issue the run or an `agent:*` stage knows already.
   */
  const drive = async ({ issue, started }: Taken): Promise<Action> => {
    const own = all.filter((event) => event.task === `issue-${issue}`);
    const first = !own.some((event) => seqOf(event) > seqOf(started));
    const resume =
      first &&
      (own.length > 0 ||
        stageOf(tracker.issue({ repo, number: issue })?.labels ?? []) !== undefined);
    const {
      ref: _ref,
      gates: _gates,
      leafGates,
      resume: _resume,
      result: given,
      ...shared
    } = input;
    const action = await leafStep({
      ...shared,
      issue,
      gates: leafGates,
      resume,
      result: first ? undefined : given,
    });
    reload();
    return action;
  };

  const inFlight = () => takes().find((taken) => !taken.finished);
  // a new lead takes the leaf in flight again: the leaf flow resumes it. A closed one without a merge is not run
  const left = input.resume ? inFlight() : undefined;
  if (left) {
    const state = stateOf(left.issue);
    if (state === 'open' || state === 'merged' || mergedPull(left.issue, left.title))
      take(left.issue, left.title);
    else
      record(
        left.issue,
        state === 'delivered' ? 'merged' : 'ended',
        `the issue was closed meanwhile (${state})`,
      );
  }

  /** Merged and still open: closing automation may close it a moment after the merge. */
  const merged: Held[] = [];
  /** The leaves taken since the resume: none is taken a second time. */
  const skip = new Set<number>(
    takes()
      .filter((taken) => seqOf(taken.started) > epoch)
      .map((taken) => taken.issue),
  );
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
    const found = takes().find(
      (taken) =>
        seqOf(taken.started) > epoch && fieldsOf(taken.finished, 'deliver').refused === true,
    );
    return found && String(fieldsOf(found.finished, 'step').text);
  };

  let waiting: Held[] = [];
  for (;;) {
    let leaf = inFlight();
    if (!leaf) {
      if (refused() !== undefined) break;
      const picked = next();
      if (!picked.found) {
        waiting = picked.waiting;
        break;
      }
      take(picked.found.number, picked.found.title);
      skip.add(picked.found.number);
      leaf = inFlight()!;
    }
    const action = await drive(leaf);
    if (action.do !== 'end') return action;
    const { outcome, reason, pr } = action.report;
    const finished = all
      .filter((event) => event.task === `issue-${leaf.issue}` && event.type === 'task.finished')
      .at(-1);
    record(leaf.issue, outcome, reason, {
      ...(pr && { pr }),
      ...(fieldsOf(finished, 'deliver').refused === true && { refused: true }),
    });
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
    // a leaf that ended without a merge before a resume is held only as `next-issue` says now
    const state = stateOf(issue);
    if (state === 'delivered') delivered.push(leaf);
    else if (state !== 'dropped' && seqOf(finished) > epoch) waiting.push({ ...leaf, reason });
  }
  if (merged.length > 0) {
    // blocked leaves follow once what is merged is closed
    const at = Date.parse(String(all.at(-1)?.ts ?? '')) || now();
    const waited = Math.max(0, (now() - at) / 1000);
    if (waited < closeWait())
      return {
        do: 'wait-any',
        handles: [],
        timeout: Math.min(BACKOFF_S.max, Math.max(BACKOFF_S.min, Math.round(waited / 2))),
        why: `merged, still open: ${merged.map((leaf) => `#${leaf.number}`).join(', ')}`,
      };
    waiting.push(...merged);
  }

  const refusal = refused();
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
  };
  if (number === undefined && waiting.length === 0) report.release = release();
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
  return { do: 'end', report };

  /** Who closes what is merged into the base of the tree. */
  function closer(): ReturnType<typeof closerOf> {
    return closerOf(tracker, config.deliver?.base ?? 'release/next');
  }

  /** How long a merged leaf is waited for: the short wait only when nothing else closes it. */
  function closeWait(): number {
    return closer() === 'executor' ? CLOSE_WAIT_S : RETRY_LIMIT_S;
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
   * Closes a Feature whose sub-issues are all closed, only where nothing of the repository closes what is merged into
   * the base; a closed one is left as it is. A failed read or write is named and never ends the run.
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
      const by = closer();
      if (by === 'unknown')
        return open('not closed: whether automation of the repository closes it cannot be read');
      if (by === 'repository')
        return open('left to the repository (closing automation or the default branch)');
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
