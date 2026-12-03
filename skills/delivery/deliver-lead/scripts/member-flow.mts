// The loop members of the Objective step (#1280): a repository whose `.agents/config.json` at the base branch sets
// `deliver.objectiveMember: loop` is delivered by `deliver-loop --feature`, not by the lead's own workers. Per open, not
// deferred Feature with a ready leaf the step starts one agent worker (role `loop-member`, name `#<feature> loop`)
// whose brief is to run the loop in a worktree of that repository and report its exit code; it changes nothing itself.
//
// The state is the events of the run, never memory. The kind of a repository is the step `member-kind` of the task
// `objective`, written at its first read; a later call takes it. A Feature given to a member is the step `member`
// (`deliver`: repo, feature, leaves), written before its `start-worker` action is returned; `deliver.worker` (role
// `loop-member`, step `loop`) keeps the handle; the `step.finished` of `member` ends it with the state and the exit
// code. A Feature is given once per run. A member that is `blocked`, `error`, `gone`, refused or past its budget holds
// its Feature with that reason and gets no second try: its loop may still run. After a member, the leaves are read
// from the tracker, never from a file of the loop.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Tone } from '../../deliver/scripts/events.mts';
import type { RunEvent } from '../../deliver/scripts/gates/limits.mts';
import { UsageError } from '../../deliver/scripts/gates/result.mts';
import { HOLD_LABELS } from '../../deliver/scripts/objective.mts';
import { type ConfigLayer, resolveModel } from '../../deliver/scripts/resolve-model.mts';
import type { Tracker } from '../../deliver/scripts/tracker.mts';
import {
  type FrontierResult,
  type LeafRef,
  fieldsOf,
  keyOf,
  oneLine,
  sameRepo,
  stepName,
} from './frontier.mts';
import { type Action, GUARD_BRIEF, SCRATCH_BRIEF } from './leaf.mts';
import { skillFile } from './skill-path.mts';

/** Who delivers a repository of an Objective run: the lead's own workers, or a loop per Feature. */
export type MemberKind = 'lead' | 'loop';
/** The kind of a repository, or why it is held: its config could not be read. */
export type KindOf = { kind: MemberKind } | { held: string };

type Start = Extract<Action, { do: 'start-worker' }>;
type Wait = Extract<Action, { do: 'wait-any' }>;

const TASK = 'objective';
const KIND_STEP = 'member-kind';
const STEP = 'member';
const CONFIG = '.agents/config.json';

/**
 * `deliver.objectiveMember` of the repository of `tracker` at `base`: no file and no key are `lead`. A config that
 * cannot be read holds the repository; another value is a `UsageError` that names the repository.
 */
export function readKind(tracker: Tracker, base: string): KindOf {
  const held = (why: string): KindOf => ({
    held: `${CONFIG} of ${tracker.repo} not read: ${oneLine(why)}`,
  });
  let text: string | undefined;
  try {
    text = tracker.fileAt(base, CONFIG);
  } catch (error) {
    return held(String((error as Error)?.message ?? error));
  }
  if (text === undefined) return { kind: 'lead' };
  let config: unknown;
  try {
    config = JSON.parse(text);
  } catch (error) {
    return held(`no JSON (${String((error as Error)?.message ?? error)})`);
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return held('not an object');
  const deliver = (config as { deliver?: unknown }).deliver;
  const value =
    deliver && typeof deliver === 'object'
      ? (deliver as { objectiveMember?: unknown }).objectiveMember
      : undefined;
  if (value === undefined || value === 'lead') return { kind: 'lead' };
  if (value === 'loop') return { kind: 'loop' };
  throw new UsageError(
    `deliver.objectiveMember of ${tracker.repo} is lead or loop, not ${JSON.stringify(value)}`,
  );
}

/** The kinds recorded in the run, by the lower-case repository name. */
export function recordedKinds(all: RunEvent[]): Map<string, KindOf> {
  const found = new Map<string, KindOf>();
  for (const event of all) {
    if (event.task !== TASK || event.type !== 'step.finished' || stepName(event) !== KIND_STEP)
      continue;
    const d = fieldsOf(event, 'deliver');
    const repo = String(d.repo ?? '').toLowerCase();
    if (found.has(repo)) continue;
    found.set(
      repo,
      d.member === 'lead' || d.member === 'loop'
        ? { kind: d.member }
        : { held: String(d.held ?? 'held') },
    );
  }
  return found;
}

/** The events that record the kind of `repo`: written once per run, before anything of the repository starts. */
export function recordKind(
  emit: (type: string, body: Record<string, unknown>, tone?: Tone) => void,
  repo: string,
  kind: KindOf,
): void {
  emit('step.started', {
    task: TASK,
    step: { name: KIND_STEP, text: `deliver.objectiveMember of ${repo}` },
    deliver: { repo },
  });
  emit(
    'step.finished',
    {
      task: TASK,
      step: { name: KIND_STEP, text: 'kind' in kind ? `${repo}: ${kind.kind}` : kind.held },
      deliver: { repo, ...('kind' in kind ? { member: kind.kind } : { held: kind.held }) },
    },
    'kind' in kind ? 'neutral' : 'warning',
  );
}

export type MemberFlowInput = {
  /** The events of the run, kept current by the writer of the caller. */
  all: RunEvent[];
  /** Writes an event; `repo` qualifies it as an event of that repository. */
  emit: (type: string, body: Record<string, unknown>, tone: Tone, repo?: string) => void;
  base: string;
  now: () => number;
  /** How long the lead waits for one member, in seconds. */
  budget: number;
  harness?: string;
  layers?: ConfigLayer[];
  /** The `SKILL.md` of `deliver` next to the lead; default the one of this installation. */
  deliverSkill?: () => string | undefined;
};

/** A Feature given to a member, from its events. */
type MemberState = {
  repo: string;
  feature: number;
  title: string;
  leaves: LeafRef[];
  started: RunEvent;
  worker?: RunEvent;
  done?: RunEvent;
};

/** The name of the member of a Feature: `#<feature> loop`. */
const nameOf = (state: { feature: number }) => `#${state.feature} loop`;

/** The exit code a member reports: a line `exit code: <n>` of its report (a path or the text). */
export function exitCodeOf(report: string | undefined): number | undefined {
  if (!report) return undefined;
  let text = report;
  try {
    if (existsSync(report) && statSync(report).isFile()) text = readFileSync(report, 'utf8');
  } catch {
    // the report is its text
  }
  const found = /exit code\W{0,3}(-?\d+)/i.exec(text);
  return found ? Number(found[1]) : undefined;
}

export function memberFlow(input: MemberFlowInput) {
  const { all, now, budget } = input;

  /** The Features given to a member in this run, in the order of their start. */
  const states = (): MemberState[] => {
    const found: MemberState[] = [];
    const of = (repo: string, feature: number) =>
      found.find((s) => s.feature === feature && sameRepo(s.repo, repo));
    for (const event of all) {
      const d = fieldsOf(event, 'deliver');
      if (event.task === TASK && stepName(event) === STEP) {
        if (event.type === 'step.started' && !of(String(d.repo), Number(d.feature)))
          found.push({
            repo: String(d.repo),
            feature: Number(d.feature),
            title: String(d.title ?? ''),
            leaves: (Array.isArray(d.leaves) ? d.leaves : []).map((leaf: unknown) => {
              const l = leaf as { repo?: unknown; number?: unknown };
              return { repo: String(l.repo), number: Number(l.number) };
            }),
            started: event,
          });
        else if (event.type === 'step.finished') {
          const state = of(String(d.repo), Number(d.feature));
          if (state && !state.done) state.done = event;
        }
      } else if (event.type === 'deliver.worker' && d.role === 'loop-member') {
        const state = of(String(d.repo), Number(d.issue));
        if (state && !state.worker) state.worker = event;
      }
    }
    return found;
  };
  const open = () => states().filter((state) => !state.done);

  /** The `deliver` skill of this installation: its loop script. A missing one stops the step before a start. */
  const loopScript = (): string => {
    const file = (input.deliverSkill ?? (() => skillFile('deliver')))();
    if (!file)
      throw new Error(
        'the installation of deliver-lead lacks the skill deliver: install it next to deliver-lead, then call the step again',
      );
    return path.join(path.dirname(file), 'scripts', 'deliver-loop.mts');
  };

  /** The model of a member: it only runs a command and waits, so the `fast` tier. */
  const model = () => {
    const resolved = resolveModel({
      role: 'implement',
      tier: 'fast',
      harness: input.harness ?? 'claude',
      layers: input.layers ?? [],
    });
    return {
      model: resolved.model,
      tier: resolved.tier,
      ...(resolved.effort && { effort: resolved.effort }),
    };
  };

  /** The `start-worker` action of a member, rebuilt from its events: a repeated call returns the same one. */
  const startOf = (state: { repo: string; feature: number }): Start => {
    const script = loopScript();
    const command = `node ${script} --feature ${state.feature}`;
    const picked = model();
    return {
      do: 'start-worker',
      role: 'loop-member',
      name: nameOf(state),
      brief: [
        `Run the loop of Feature #${state.feature} of ${state.repo} in this worktree, detached at ${input.base}.`,
        GUARD_BRIEF,
        SCRATCH_BRIEF,
        `Run \`${command}\` at the root of this worktree as a command of its own. It may run for hours: start it in the background, wait for it to end and never stop it.`,
        'Change nothing yourself: no edit, commit, push, merge, comment or label. The loop does the work; the lead reads its outcome from the tracker.',
        'End with a final report: a line `exit code: <n>` with the exit code of the loop, then its last summary lines.',
      ].join('\n'),
      branch: input.base,
      base: input.base,
      model: picked.model,
      tier: picked.tier,
      ...(picked.effort && { effort: picked.effort }),
      repo: state.repo,
      env: {},
    };
  };

  /**
   * Gives the Feature to a member: the action is built first (a missing `deliver` skill throws and writes nothing),
   * then the step `member` is written. The caller returns the start through `pending`.
   */
  function start(repo: string, feature: number, title: string, leaves: LeafRef[]): void {
    startOf({ repo, feature });
    input.emit(
      'step.started',
      {
        task: TASK,
        step: { name: STEP, text: `deliver-loop --feature ${feature} in ${repo}` },
        deliver: { repo, feature, title, leaves },
      },
      'info',
    );
  }

  /** Ends the member of a Feature: its state, the exit code it reported and the reason. */
  function finish(
    state: MemberState,
    outcome: { state: string; exitCode?: number; reason: string },
  ): void {
    input.emit(
      'step.finished',
      {
        task: TASK,
        step: { name: STEP, text: outcome.reason },
        deliver: {
          repo: state.repo,
          feature: state.feature,
          state: outcome.state,
          ...(outcome.exitCode !== undefined && { exitCode: outcome.exitCode }),
        },
      },
      outcome.state === 'done' && outcome.exitCode === 0 ? 'success' : 'warning',
    );
  }

  const left = (state: MemberState) =>
    budget - (now() - (Date.parse(String(state.worker?.ts ?? '')) || now())) / 1000;
  const timedOut = (state: MemberState): boolean => {
    if (left(state) > 0) return false;
    finish(state, {
      state: 'timeout',
      reason: `the loop of #${state.feature} held: no end within ${budget} s`,
    });
    return true;
  };

  /**
   * Takes the result of the previous verb when it concerns a member: the answer to its start, or its outcome. Returns
   * `taken` (the result is a member's, not a leaf's) and `applied` (a member ended: the plan is read again). A
   * `timeout` that names no handle is read for every running member as well.
   */
  function take(result: FrontierResult | undefined): { taken: boolean; applied: boolean } {
    const none = { taken: false, applied: false };
    if (!result) return none;
    const cases = states();
    const workerOf = (handle: string | undefined) =>
      handle === undefined
        ? undefined
        : cases.find((state) => fieldsOf(state.worker, 'deliver').handle === handle);
    // the answer to a start: the handle of the worker named `#<feature> loop`
    if (
      result.handle !== undefined &&
      result.state === undefined &&
      result.report === undefined &&
      result.name !== undefined
    ) {
      if (workerOf(result.handle)) return { taken: true, applied: false };
      const pending = open().find(
        (state) =>
          !state.worker &&
          nameOf(state) === result.name &&
          (result.repo === undefined || sameRepo(state.repo, result.repo)),
      );
      if (!pending) return none;
      const s =
        typeof result.session === 'string' && result.session !== '' ? result.session : undefined;
      input.emit(
        'deliver.worker',
        {
          deliver: {
            issue: pending.feature,
            role: 'loop-member',
            step: 'loop',
            handle: result.handle,
            name: nameOf(pending),
            ...(s && { session: s }),
          },
        },
        'neutral',
        pending.repo,
      );
      return { taken: true, applied: false };
    }
    // a start the host refused: the Feature is held, no second try
    if (result.handle === undefined && result.error !== undefined && result.name !== undefined) {
      const pending = open().find((state) => !state.worker && nameOf(state) === result.name);
      if (!pending) return none;
      finish(pending, {
        state: 'refused',
        reason: `the loop of #${pending.feature} held: did not start (${oneLine(result.error)})`,
      });
      return { taken: true, applied: true };
    }
    const mine = workerOf(result.handle);
    if (mine) {
      if (mine.done) return { taken: true, applied: false };
      let applied = false;
      if (result.state === 'timeout') applied = timedOut(mine);
      else if (result.state === 'done') {
        const exitCode = exitCodeOf(result.report);
        finish(mine, {
          state: 'done',
          ...(exitCode !== undefined && { exitCode }),
          reason: `the loop of #${mine.feature} ended${exitCode === undefined ? ' without an exit code' : ` with exit code ${exitCode}`}`,
        });
        // its report is read: its terminal is closed (host-verbs.md, Closing a worker)
        input.emit(
          'deliver.closed',
          { deliver: { ...fieldsOf(mine.worker, 'deliver'), repo: mine.repo } },
          'neutral',
          mine.repo,
        );
        applied = true;
      } else if (['blocked', 'error', 'gone'].includes(String(result.state))) {
        const why =
          result.state === 'error' && result.timedOut ? 'session timeout' : String(result.state);
        finish(mine, {
          state: String(result.state),
          reason: `the loop of #${mine.feature} held: the member ended without an exit code (${why})`,
        });
        applied = true;
      }
      return { taken: true, applied };
    }
    // the time of a wait that names no member passed: every running member decides by its own clock
    let applied = false;
    if (result.state === 'timeout' && result.handle === undefined)
      for (const state of open()) if (state.worker && timedOut(state)) applied = true;
    return { taken: false, applied };
  }

  /** The start of the first member whose worker has not been started yet. */
  const pending = (): Start | undefined => {
    const state = open().find((s) => !s.worker);
    return state && startOf(state);
  };

  /** One wait for each running member, within the member budget. */
  const waits = (): Wait[] =>
    open().flatMap((state) =>
      state.worker
        ? [
            {
              do: 'wait-any' as const,
              handles: [String(fieldsOf(state.worker, 'deliver').handle)],
              timeout: Math.max(60, Math.ceil(left(state))),
            },
          ]
        : [],
    );

  /** Whether the Feature was given to a member in this run. */
  const given = (repo: string, feature: number) =>
    states().some((s) => s.feature === feature && sameRepo(s.repo, repo));

  /** The members in flight: given and not ended. */
  const running = () => open();

  /** The leaves of every member of the run, by `keyOf`: the report lists them from the tracker. */
  const covered = () => new Set(states().flatMap((s) => s.leaves.map(keyOf)));

  /** The ends of the members, as times in milliseconds. */
  const ends = () => states().flatMap((s) => (s.done ? [Date.parse(String(s.done.ts ?? ''))] : []));

  /**
   * The leaves of the members that ended, read from the tracker: closed ones are delivered, open ones wait with the
   * hold labels they carry and the exit code of the member, or the reason the member was held.
   */
  const report = (trackerFor: (repo: string) => Tracker) => {
    const delivered: { repo: string; number: number; title: string }[] = [];
    const waiting: { repo: string; number: number; title: string; reason: string }[] = [];
    for (const state of states()) {
      const d = fieldsOf(state.done, 'deliver');
      const why = String(fieldsOf(state.done, 'step').text ?? '');
      for (const leaf of state.leaves) {
        let issue: ReturnType<Tracker['issue']>;
        try {
          issue = trackerFor(state.repo).issue(leaf);
        } catch {
          issue = undefined;
        }
        const named = { repo: leaf.repo, number: leaf.number, title: issue?.title ?? '' };
        if (issue?.state === 'closed') {
          if (!['not_planned', 'duplicate'].includes(issue.stateReason ?? ''))
            delivered.push(named);
          continue;
        }
        const holds = (issue?.labels ?? []).filter(
          (label) => label === 'agent:handover' || HOLD_LABELS.includes(label),
        );
        const reason = !state.done
          ? `the loop of #${state.feature} did not end`
          : d.state === 'done'
            ? `open after the loop of #${state.feature} (exit code ${typeof d.exitCode === 'number' ? d.exitCode : 'unknown'}): ${holds.length > 0 ? holds.join(', ') : 'no hold label'}`
            : `${why}${holds.length > 0 ? ` (${holds.join(', ')})` : ''}`;
        waiting.push({ ...named, reason });
      }
    }
    return { delivered, waiting };
  };

  return {
    start,
    take,
    pending,
    waits,
    given,
    running,
    covered,
    ends,
    report,
    started: () => states().length,
  };
}
