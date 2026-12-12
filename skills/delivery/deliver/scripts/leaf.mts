// The leaf flow of deliver (ADR 0012, ADR 0023): one PBI or Bug is implemented, reviewed, guarded and merged. `leafStep` is
// stateless: every call reads the run's agent-events (and the tracker), runs the gate scripts of
// `scripts/gates/` and returns the one host verb (host-verbs.md of `host-poimen`) its caller executes next, or `end`.
// The caller (the leaf driver of the loop, or `step.mts` by hand) passes the outcome of that verb back as `result`.
// Every event is written before the verb it records is returned, so a repeated call with the same result returns the same action without repeating a step. Each branch is
// chosen by a gate word or the worker's state, never by the text of a report: only whether there is one counts. A
// `blocked` worker hands the issue over with its question; nobody answers it.
//
// Events of the task `issue-<n>` (profile deliver@2), in this order on the pass path:
//   task.started; step.started `implement` (`deliver`: role, base, branch, model, merged-meanwhile file);
//   deliver.worker (the handle of the started worker); step.finished `implement`; step.started `review-<n>` (`n`,
//   `deliver`: the reviewed commit `head`, the pull request, the verdict file of that round and, with a parent
//   Feature, its file); deliver.worker;
//   step.finished `review-<n>` (`review round <n>: <verdict>`, as the loop writes it); step.started (`deliver.head`)
//   and step.finished `merge`; deliver.merged; task.finished `succeeded`.
// The `step.finished` of a worker step (implement, review-<n>, fix-<n>, a conflict repair) carries `deliver.worker`
// (#1365): `harness`, `model`, `session` (the id the host reports at the start or the end of the worker), `started`,
// `ended`, `seconds` and, when the host reports it (agentlens by session id, or the harness), `usage` with `input`,
// `output`, `cache` and `cost`, each `{ value, basis: measured|estimated }`; what the host did not report is left out.
// A run of its own (`step.mts`) ends with `run.finished`, whose `deliver.lead` holds the caller's session
// (`step.mts --lead <file>`: harness, model, session, usage).
// Between them, each result of a gate is a `deliver.gate` event without a task (`deliver`: `gate`, `result`, `reason`
// unless `pass`, `ms`, `calls`), once per word until the next event of the task. No decision reads it.
// Before every review round the executor runs the gate of the repository (`gate` of `.agents/config.json` at the
// merge base) at the pushed head in a worktree of its own (#1652, `gates/project-gate.mts`): red, or past its timeout,
// starts `fix-<n>` (`deliver.counted` fix) whose review file is the output of the failed step, and no review; a
// repository without a gate passes (`deliver.gate` with `skipped`).
// Off it: a `changes` verdict starts `fix-<n>` (`deliver.counted` fix, `deliver.reviewFile`), then the next review
// round; a missing verdict, a timeout, `error` (also a harness failure) or `gone` start the same step once more
// (`deliver.counted` retry, `deliver.attempt`); both only while the limits gate allows it. `retry` waits (`wait-any`
// without handles) and runs the same gate again. Every other end without a merge hands over as the loop does
// (`deliver.handover` or `deliver.aside`, the `agent:handover` label, one `deliver-handover` comment); only a start the
// host refused leaves the issue as it is. Each end without a merge has a class (`deliver.class`, `report.class`).
// Labels: the flow writes `agent:handover` only; a start and a merge remove every `agent:*` label (ADR 0017).
// A merge the flow performed itself (`deliver.merged` of its step.finished `merge`: the commit) closes the issue at
// once, while the tracker says that pull request delivers it (#1245, #1321). A pull request merged by anyone else
// closes nothing here; a failed close is named in the reason and the task still ends as merged. The milestone and the
// comment on the closed issue stay the work of automation of the repository.
// A merge removes no worktree and no branch: the host that made the worktrees of its workers removes them
// (host-verbs.md, "What a host must offer").
// A conflict (`fail` of merge-approved, `evidence.conflict`) is an update round (`update-<n>`, `deliver.counted` update, `deliver.conflict`; 3 per run, apart from the fix rounds, #1501)
// whose brief says to merge the base; the new head goes to a review round of its own, then to the merge (#1224).
// A pull request the merge queue removed for a failed check of its merge group (`evidence.cause` `checks`) or a conflict
// gets such an update round too, from the same 3 (`deliver.queueRed`: the checks, whose log tails are its review file);
// removed for any other reason it is set aside (#1622).
// A check that is red on the pull request and not on the base (`fail` of merge-approved, `evidence.red`) is a fix round
// too: its review file holds the failed job log (#1440). The checks of the base decide: red there too, no round.
// Start (#1312): a call without `result` while no task of the issue runs in the run begins the task anew, and the
// tracker alone decides the next step: a merged pull request of the issue ends as delivered, no open pull request
// starts the implementer, an open one goes to review at its head (a finished `implement` step, `deliver.resumed`
// `pull-request`). The `agent:*` label, an earlier verdict or mark and the events of another run decide nothing; the
// label is removed. The events of an earlier task of the issue in the run are history:
// only the limits gate still counts them.
//
// The parts: leaf-types.mts (action, result, gates, input), leaf-events.mts (the run file), leaf-brief.mts (the briefs),
// leaf-state.mts (the state of one call), leaf-review.mts (review rounds), leaf-rounds.mts (worker steps, merge). Every
// end of a task (`end`, `handOver`, `finish`) is written here.
import { reasonCode } from './events.mts';
import { HANDS_OFF } from './gates/guard.mts';
import { QUEUE_REMOVED } from './gates/merge-approved.mts';
import { RED_ROUNDS, UPDATE_ROUNDS } from './gates/limits.mts';
import type { RunEvent } from './gates/limits.mts';
import { issueType } from './gates/merge-base.mts';
import { type GateResult, UsageError } from './gates/result.mts';
import { startAction } from './leaf-brief.mts';
import {
  closeWorkers,
  fieldsOf,
  quoted,
  readIfThere,
  reportOf,
  seqOf,
  stepName,
  str,
  workerName,
} from './leaf-events.mts';
import {
  failedRound,
  isSecond,
  mergeRound,
  prepareReview,
  publishVerdict,
  readFeature,
  roundRecord,
  startSecond,
  verifiedVerdict,
} from './leaf-review.mts';
import {
  closeDelivered,
  finishWorkerStep,
  fixRound,
  gateReviewFile,
  mergedOf,
  performedMerge,
  recordMerged,
  recordQueued,
  recordResumed,
  recordWorker,
  redOnHead,
  queueReviewFile,
  redReviewFile,
  rerunOnce,
  retryStart,
  sessionRecord,
  startImplementer,
} from './leaf-rounds.mts';
import {
  type Flow,
  type FinishOptions,
  type LeafState,
  type StepAt,
  about,
  elapsed,
  finishFields,
  handoverBody,
  handoverNotes,
  history,
  itemOf,
  ofType,
  openStep,
  progress,
  setAsideAttention,
  startRun,
  stepAt,
  trackerAt,
} from './leaf-state.mts';
import {
  type Action,
  BACKOFF_S,
  type Body,
  HANDOVER_GATES,
  type HandoverOptions,
  type LeafInput,
  MORE_PULLS,
  type StepResult,
  RETRY_LIMIT_S,
  UNREPORTED_OK_S,
} from './leaf-types.mts';
import { queuedEvent } from './leaf-events.mts';
import { workflowPushReason } from './handover.mts';
import { type Verdict, findingsLine } from './review.mts';
import type { Pull, Tracker } from './tracker.mts';
import { unpushedWorkflows } from './worktrees.mts';
import { workerEnv } from './worker-env.mts';

export * from './leaf-types.mts';
export { GUARD_BRIEF, SCRATCH_BRIEF } from './leaf-brief.mts';
export {
  branchOf,
  eventWriter,
  finishRun,
  isMerging,
  leftOpen,
  openWorker,
  runFolder,
} from './leaf-events.mts';

/**
 * One step of the leaf flow: the next action for `issue` in `run`. Throws for wrong input (the CLI reports `usage`).
 * A succeeded worker whose report this call read and whose step is over is named in `close` of the action, once its
 * leaf goes on or ends merged (`deliver.closed`); an end without a merge names the workers left open in its report.
 */
export async function leafStep(input: LeafInput): Promise<Action> {
  return closeWorkers(input, await stepOnce(input));
}

async function stepOnce(input: LeafInput): Promise<Action> {
  const s = openStep(input);
  const finished = ofType(s, 'task.finished').at(-1);
  if (finished) return { do: 'end', report: reportOf(s.issue, finished) };
  const f = gateWords(s, endings(s));
  // a hand-over whose event is written: only its label, comment and end are left
  const handed = [...about(s, 'deliver.handover'), ...about(s, 'deliver.aside')].sort(
    (a, b) => seqOf(a) - seqOf(b),
  );
  if (handed.length) return f.completeHandover(handed.at(-1)!);
  // merged: never again through verify, guard or merge
  if (ofType(s, 'step.finished').some((event) => stepName(event) === 'merge'))
    return finishMerged(s, f);
  const current = s.steps.at(-1);
  if (!current) return startTask(s, f);
  const w = await stepAt(s, current);
  if (!w.isFinished) {
    const next = await workerStep(s, f, w);
    if (next) return next;
  }
  // the implementer finished: its pull request goes to review, a fix round to the next one
  if (w.role === 'implementer') return implemented(s, f, w);
  return reviewed(s, f, w);
}

/** The ends of a task: each is written before its action is returned. */
function endings(s: LeafState): Pick<Flow, 'finish' | 'completeHandover' | 'handOver' | 'end'> {
  /** Ends the task: written before `end` is returned. */
  const finish = (reason: string, options: FinishOptions = {}): Action => {
    const merged = options.merged ?? false;
    const deliver = finishFields(s, options);
    s.emit(
      'task.finished',
      {
        task: s.task,
        outcome: merged ? 'succeeded' : 'skipped',
        text: reason.slice(0, 1000),
        deliver,
      },
      merged ? 'success' : 'warning',
    );
    const report = reportOf(s.issue, s.all.at(-1)!);
    progress(s, 1);
    return { do: 'end', report };
  };
  /** The rest of a hand-over whose event is written: label and comment (both repeat safely), then the end. */
  const completeHandover = (event: RunEvent): Action => {
    const { why, planned, endClass, notes, d } = handoverNotes(s, event);
    const reason = planned ? `${why}${HANDS_OFF}` : why;
    const ended = finish(notes.length ? `${reason}; ${notes.join('; ')}` : reason, {
      endClass,
      gate: str(d.gate),
      word: str(d.result),
    });
    setAsideAttention(s, reason);
    return ended;
  };
  /** The hand-over of the loop: `deliver.handover` (a person merges) or `deliver.aside`, label, comment, end. */
  const handOver = (reason: string, gate?: string, options: HandoverOptions = {}): Action => {
    const planned = options.planned ?? false;
    const why = planned && reason.endsWith(HANDS_OFF) ? reason.slice(0, -HANDS_OFF.length) : reason;
    const body = handoverBody(s, why, reasonCode(why), gate, options);
    s.emit(planned ? 'deliver.handover' : 'deliver.aside', body, 'warning');
    const event = s.all.at(-1)!;
    // written after the hand-over event: a repeated call of the run completes the hand-over
    options.before?.();
    return completeHandover(event);
  };
  /**
   * A task that ends without a merge, other than by a refused start, is set aside as the loop sets it aside (#1194):
   * `deliver.aside`, the `agent:handover` label, one hand-over comment and an attention, then the end.
   */
  const end = (
    reason: string,
    options: { gate?: string; word?: string; merged?: boolean } = {},
  ): Action =>
    options.merged
      ? finish(reason, options)
      : handOver(reason, options.gate, { word: options.word ?? '' });
  return { finish, completeHandover, handOver, end };
}

/** What the word of a gate means for the task, and the check before a worker on an open pull request. */
function gateWords(s: LeafState, ends: ReturnType<typeof endings>): Flow {
  const { end, handOver } = ends;
  /** `retry`: a wait with back-off, then the same gate again; past the limit without progress the task ends. */
  const waitOrEnd = (name: string, gate: GateResult): Action => {
    // the wait of the retry limit starts again after a rerun of the checks
    const ms = (event: RunEvent | undefined) => Date.parse(String(event?.ts ?? '')) || 0;
    const since =
      Math.max(
        ms(history(s).at(-1)),
        ms(about(s, 'deliver.rerun').at(-1)),
        ms(about(s, 'deliver.queued').at(-1)),
      ) || s.now();
    const waited = Math.max(0, (s.now() - since) / 1000);
    const queued = queuedEvent(s.all, s.issue, s.repo) !== undefined;
    const limit = queued ? (s.input.mergeSeconds ?? RETRY_LIMIT_S) : RETRY_LIMIT_S;
    // the checks of a queued pull request are the queue's: nothing is rerun
    if (
      waited >= limit &&
      !queued &&
      name === 'merge-approved' &&
      gate.evidence.error === undefined
    ) {
      const again = rerunOnce(s, `checks did not finish (${gate.reason})`, gate.reason);
      if (again) return again;
    }
    if (waited >= limit)
      return end(
        name === 'merge-approved' && gate.evidence.error === undefined
          ? `checks did not finish (${gate.reason})`
          : `${name}: ${gate.reason} (still retry after ${limit / 60} min)`,
        { gate: name, word: gate.result },
      );
    const timeout = Math.min(BACKOFF_S.max, Math.max(BACKOFF_S.min, Math.round(waited / 2)));
    return { do: 'wait-any', handles: [], timeout, why: `${name}: ${gate.reason}` };
  };
  /** `undefined` on `pass`; `retry` waits, `owner` of a hand-over gate hands over, another word ends. */
  const decide = (name: string, gate: GateResult): Action | undefined => {
    if (gate.result === 'pass') return undefined;
    if (gate.result === 'retry') return waitOrEnd(name, gate);
    // a person merges only by the word of guard or merge-approved: their reason ends with HANDS_OFF
    if (gate.result === 'owner' && HANDOVER_GATES.has(name))
      return handOver(gate.reason, name, {
        planned: name !== 'limits' && gate.reason.endsWith(HANDS_OFF),
      });
    return end(`${name}: ${gate.reason}`, { gate: name, word: gate.result });
  };
  /**
   * Before a worker starts on an open pull request, as the loop checks it (#1194): two open pull requests of the
   * issue, or one that changes a protected path (agent settings, hooks: a checkout would run them with the rights of
   * the executor), are handed over. The guard judges the paths only here; the risk is judged at the merge. A conflict
   * of such a pull request gets no repair here, unlike the loop's `repairConflict`: that session checks out the branch,
   * its protected paths too (#1229). Under the loop the repair of handed-over pull requests at the end of the run runs it.
   */
  const beforeSession = async (at: Tracker, pull: Pull): Promise<Action | undefined> => {
    let head = 'none';
    try {
      head = at.compareRefs(pull).head;
    } catch {
      head = 'unknown';
    }
    s.pr = pull.url;
    s.prNumber = pull.id;
    s.head = head;
    const others = pull.others ?? [];
    if (others.length)
      return handOver(`${MORE_PULLS} (${[pull.url, ...others].join(', ')})${HANDS_OFF}`, 'guard', {
        planned: true,
        head,
        pulls: [pull.url, ...others],
      });
    const gate = await s.gates.guard([String(pull.id), '--paths-only', '--tracker', at.name]);
    if (gate.result === 'pass') return undefined;
    if (gate.result === 'owner')
      return handOver(gate.reason, 'guard', { planned: gate.reason.endsWith(HANDS_OFF), head });
    return decide('guard', gate);
  };
  return { ...ends, waitOrEnd, decide, beforeSession };
}

/** Merged: no `agent:*` label is left (ADR 0009), one `deliver.merged`; a failed label call does not undo the merge. */
async function finishMerged(s: LeafState, { end }: Flow): Promise<Action> {
  const cleared = s.gates.stage(s.tracker, itemOf(s), undefined);
  recordMerged(s);
  const performed = performedMerge(s);
  const how = performed ? 'merged by the step script (gate merge-approved: pass)' : 'merged';
  const notes = [
    how,
    cleared.result === 'pass' ? undefined : `stage not cleared: ${cleared.reason}`,
    await closeDelivered(s),
  ];
  return end(notes.filter(Boolean).join('; '), {
    merged: true,
    ...(performed && { gate: 'merge-approved', word: 'pass' }),
  });
}

/** A start reads the tracker alone (#1312); a `retry` of its gates comes back here. */
async function startTask(s: LeafState, f: Flow): Promise<Action> {
  const { finish } = f;
  const { tracker, repo, issue } = s;
  const found = tracker.issue({ repo, number: issue });
  if (!found) throw new UsageError(`#${issue} not found in ${repo}`);
  // `deliver.requireReady`: an issue without a valid ready mark ends the run before any worker starts, an open pull
  // request of it included. The issue never was in work: no label, no comment (#1372).
  const unready = tracker.readyReason?.({ repo, number: issue });
  if (unready) {
    startRun(s, found);
    return finish(unready, { endClass: 'owner-decides', next: `planner refine ${issue}` });
  }
  // the issue was read once: the gates apply their rule to it
  return fromTracker(s, f, found, { repo, issue: () => found } as unknown as Tracker);
}

/**
 * The start (#1312): the tracker decides, never the `agent:*` label, a verdict or mark of before or the events of
 * another run. A merged pull request of the issue ends as delivered; no open pull request starts the implementer;
 * an open one is recorded as a finished implementer, so the next call reviews it at its head. A verdict of an earlier
 * run is never used: an approved pull request that was not merged is reviewed once more.
 */
async function fromTracker(
  s: LeafState,
  f: Flow,
  found: { number: number; title: string; url: string; body: string; labels: string[] },
  reader: Tracker,
): Promise<Action> {
  const { end, decide } = f;
  startRun(s, found);
  const mergeBase = s.gates.mergeBase(reader, s.issue, s.config);
  const stop = decide('merge-base', mergeBase);
  if (stop) return stop;
  const base = String(mergeBase.evidence.base);
  s.backmerge = str(mergeBase.evidence.backmerge);
  const at = await trackerAt(s, base);
  const pull = at.pullOf(itemOf(s));
  const merged = mergedOf(s, at, pull);
  if (merged) {
    // merged before: never through the merge gate again
    s.pr = merged.url;
    const cleared = s.gates.stage(at, itemOf(s), undefined);
    const notes = [
      'already merged',
      cleared.result === 'pass' ? undefined : `stage not cleared: ${cleared.reason}`,
    ];
    return end(notes.filter(Boolean).join('; '), { merged: true });
  }
  // the work goes on: no `agent:*` label of before is left (ADR 0017)
  const cleared = decide('stage', s.gates.stage(s.tracker, itemOf(s, found.title), undefined));
  if (cleared) return cleared;
  if (!pull)
    return startImplementer(s, f, found, issueType(found.labels, found.title) ?? 'pbi', mergeBase);
  recordResumed(s, found, base, pull);
  // the recorded implementer is the state now: the flow goes on from it
  return leafStep({ ...s.input, result: undefined });
}

/** The second try of a step (it ended without a result): counted by the limits gate. */
async function again(s: LeafState, f: Flow, w: StepAt, text: string): Promise<Action> {
  const { handOver, beforeSession } = f;
  const started = w.current;
  let open: Pull | undefined;
  try {
    open = w.at.pullOf(itemOf(s));
  } catch {
    // no pull request known: nothing is checked out but the base
  }
  const held = open && (await beforeSession(w.at, open));
  if (held) return held;
  let featureFile: string | undefined;
  if (fieldsOf(started, 'deliver').role === 'reviewer') {
    // read again for each attempt, as in the loop
    const feature = readFeature(s, stepName(started), true);
    if ('problem' in feature)
      return handOver(`review failed: ${feature.problem}`, 'limits', {
        before: () => failedRound(s, started),
      });
    featureFile = feature.file;
  }
  return retryStart(s, started, text, featureFile);
}

/** The worker of the current step: its start, its handle, and what its answer means. `undefined`: it finished. */
async function workerStep(s: LeafState, f: Flow, w: StepAt): Promise<Action | undefined> {
  const { handOver, end } = f;
  const { issue, budget } = s;
  const { role } = w;
  const worker = w.workers.find((event) => {
    const d = fieldsOf(event, 'deliver');
    return d.issue === issue && d.step === w.name && w.after(event);
  });
  if (!worker) return workerStart(s, f, w);
  const handle = String(fieldsOf(worker, 'deliver').handle);
  const answer = s.result?.handle === handle ? s.result : undefined;
  // the session budget: a timeout waits again within it; the worker may still push, so no second worker starts on
  // its branch
  const left = budget - elapsed(s, worker);
  const wait = (): Action =>
    left > 0
      ? { do: 'wait-any', handles: [handle], timeout: Math.max(60, Math.ceil(left)) }
      : handOver('session timeout', undefined, { word: 'timeout' });
  // nobody answers a worker: its question goes to the owner with the hand-over
  if (answer?.state === 'blocked')
    return handOver(
      `needs-decision: the ${role} asks: ${quoted(answer.question || 'no question given')}`,
      undefined,
      { endClass: 'owner-decides' },
    );
  if (answer?.state === 'error' || answer?.state === 'gone') return workerFailed(s, f, w);
  if (answer?.state !== 'done') return wait();
  if (typeof answer.report !== 'string' || !answer.report.trim())
    return end(`the ${role} left no report: the work is not done`);
  // the report is a claim: what counts is the pull request and the verdict file the gates read
  let text = `${w.name === 'implement' ? 'implementer' : w.name} finished`;
  let recorded: Body = {};
  if (role === 'reviewer') {
    const verdict = await reviewerDone(s, f, w, worker, answer);
    if ('action' in verdict) return verdict.action;
    ({ text, recorded } = verdict);
    // the verdict of a round of two reviewers ends the round: its own step, before the one of the second reviewer
    if (verdict.round)
      s.emit(
        'step.finished',
        {
          task: s.task,
          step: { ...fieldsOf(w.current, 'step'), name: w.name.replace(/-second$/, ''), text },
          deliver: {
            ...(verdict.round.deliver as Body),
            worker: verdict.round.worker,
            // the first reviewer is closed with the second one: the round is over (#1586)
            ...(typeof w.cd.firstHandle === 'string' && { firstHandle: w.cd.firstHandle }),
          },
        },
        text.endsWith('changes') ? 'warning' : 'success',
      );
    if (verdict.round) recorded = {};
  }
  finishWorkerStep(s, w, worker, answer, text, recorded);
  return undefined;
}

/** The step has no worker yet: the answer to its start, or the start again. */
function workerStart(s: LeafState, f: Flow, w: StepAt): Action {
  const { finish, end } = f;
  const { issue, result, budget } = s;
  const { role, current } = w;
  // a handle is taken only as the answer to this start: no state or report, the name asked for, and no
  // handle the run knows already (of this issue or another one)
  const known = new Set(w.workers.map((event) => fieldsOf(event, 'deliver').handle));
  const startAnswer =
    result?.handle !== undefined &&
    result.state === undefined &&
    result.report === undefined &&
    (result.name === undefined || result.name === workerName(issue, current));
  if (startAnswer && !known.has(result.handle))
    return recordWorker(s, w, result, workerName(issue, current));
  // the host refused the start: no hand-over, the issue keeps its stage and the next run starts again
  if (!result?.handle && result?.error)
    return finish(`the ${role} did not start: ${result.error}`, { endClass: 'refused' });
  // a handle that is no answer to this start: a repeated call returns the start again, within the budget
  if (result?.handle !== undefined && elapsed(s, current) >= budget)
    return end(
      `the ${role} did not start: no handle for ${workerName(issue, current)} within ${budget / 60} min`,
    );
  return startAction(issue, current, s.config);
}

/** A worker that ended without a result (`error`, also a harness failure, or `gone`): one second try per step. */
async function workerFailed(s: LeafState, f: Flow, w: StepAt): Promise<Action> {
  const { handOver, decide } = f;
  const { role } = w;
  const answer = s.result!;
  const harness = answer.state === 'error' && answer.failure === 'harness';
  const limit = s.gates.limits({
    events: s.all,
    issue: s.issue,
    kind: 'retry',
    repo: s.repo,
    step: w.name,
  });
  const ended = harness
    ? 'a harness failure'
    : answer.timedOut
      ? 'a session timeout'
      : answer.state;
  if (limit.result === 'pass') return again(s, f, w, `one more session after ${ended}`);
  if (limit.result !== 'owner') return decide('limits', limit)!;
  return handOver(
    harness
      ? `session failed: the harness failed again: the ${role} ended without a result`
      : answer.timedOut
        ? 'session timeout'
        : `session failed: the ${role} ended without a result (${answer.state})`,
    'limits',
  );
}

/**
 * The verdict of a finished reviewer: the file of this round for the commit it reviewed (the head of the pull request
 * is checked before the merge). Without one the round is tried once more, then handed over.
 */
async function reviewerDone(
  s: LeafState,
  f: Flow,
  w: StepAt,
  worker: RunEvent,
  answer: StepResult,
): Promise<
  { action: Action } | { text: string; recorded: Body; round?: { deliver: Body; worker: unknown } }
> {
  const { handOver, decide } = f;
  const head = String(w.cd.head);
  const content = readIfThere(String(w.cd.verdictFile));
  const checked = s.gates.verifyVerdict({ content, reviewedHead: head, prHead: head });
  const verdict =
    checked.result === 'pass'
      ? 'approve'
      : Array.isArray(checked.evidence.findings)
        ? 'changes'
        : undefined;
  const round = String(fieldsOf(w.current, 'step').n);
  if (!verdict) {
    const limit = s.gates.limits({
      events: s.all,
      issue: s.issue,
      kind: 'retry',
      repo: s.repo,
      step: w.name,
    });
    if (limit.result === 'pass')
      return {
        action: await again(s, f, w, `review round ${round}: ${checked.reason}, one retry`),
      };
    const failed = () => failedRound(s, w.current);
    if (limit.result !== 'owner') {
      failed();
      return { action: decide('limits', limit)! };
    }
    return { action: handOver(`review failed: ${checked.reason}`, 'limits', { before: failed }) };
  }
  // a high-risk round with `models.secondReview`: the second reviewer starts on the same head next to the first (#1586)
  if (!isSecond(w) && typeof w.cd.second === 'object' && w.cd.second !== null) {
    const record = sessionRecord(s, w, worker, answer);
    const started = startSecond(s, w, record, String(fieldsOf(worker, 'deliver').handle));
    if ('problem' in started)
      return {
        action: handOver(`review failed: ${started.problem}`, 'limits', {
          before: () => failedRound(s, w.current),
        }),
      };
    return { action: startAction(s.issue, s.all.at(-1)!, s.config) };
  }
  if (isSecond(w)) {
    const merged = mergeRound(s, w, verifiedVerdict(verdict, checked), content!);
    if (!merged)
      return {
        action: handOver('review failed: the first verdict is gone', 'limits', {
          before: () => failedRound(s, w.current),
        }),
      };
    publishVerdict(s, w, Number(round), merged.verdict, head, merged.content);
    return {
      text: `review round ${round}: ${merged.verdict.verdict}`,
      recorded: {},
      round: {
        deliver: roundRecord(merged.verdict.verdict, head, merged.file, merged.content)
          .deliver as Body,
        worker: w.cd.firstWorker,
      },
    };
  }
  publishVerdict(s, w, Number(round), verifiedVerdict(verdict, checked), head, content!);
  return {
    text: `review round ${round}: ${verdict}`,
    recorded: roundRecord(verdict, head, String(w.cd.verdictFile), content!),
  };
}

/** The implementer finished: its pull request goes to a review round, unless it asked a question, left a workflow commit or has none. */
async function implemented(s: LeafState, f: Flow, w: StepAt): Promise<Action> {
  const { handOver, end, beforeSession } = f;
  const { at, base } = w;
  const pull = at.pullOf(itemOf(s));
  // the implementer asked a question (the `needs-decision` label): an open pull request is no answer to it
  if (s.tracker.needsDecision(itemOf(s))) {
    if (pull) {
      s.pr = pull.url;
      s.prNumber = pull.id;
    }
    return handOver('needs-decision', undefined, {
      endClass: 'owner-decides',
      word: '',
      head: pull ? at.compareRefs(pull).head : 'none',
    });
  }
  // a workflow commit of this session stayed local: the App cannot push it, a person does (#1569)
  const stuck = w.cd.resumed ? undefined : unpushedWorkflows(s.cwd, s.issue, pull?.branch);
  if (stuck) {
    s.pr = pull?.url;
    s.prNumber = pull?.id;
    return handOver(workflowPushReason(s.cwd, stuck), undefined, {
      endClass: 'owner-decides',
      word: '',
      // the marker of the comment: a new commit is a new comment, never the command of an old one
      head: stuck.commit,
    });
  }
  if (!pull) return end('session ended without a pull request');
  s.pr = pull.url;
  s.prNumber = pull.id;
  const target = at.pullRequest(pull.id).base;
  if (target !== base) return end(`the pull request goes into ${target}, not into ${base}`);
  const held = await beforeSession(at, pull);
  if (held) return held;
  const refs = at.compareRefs(pull);
  const head = refs.head;
  const red = await gateHead(s, f, w, pull, refs);
  if (red) return red;
  const { feature, start } = prepareReview(s, w, pull, head);
  if ('problem' in feature)
    return handOver(`review failed: ${feature.problem}`, 'limits', {
      head,
      before: () => {
        start();
        failedRound(s, s.all.at(-1)!);
      },
    });
  start();
  return startAction(s.issue, s.all.at(-1)!, s.config);
}

/**
 * The gate of the repository at the pushed head, after every implement and fix step (#1652). Red (the command failed
 * or timed out) starts a fix round with its output as the findings, counted as a fix round, and no review; a repository
 * without a gate passes. `undefined`: the review starts.
 */
async function gateHead(
  s: LeafState,
  f: Flow,
  w: StepAt,
  pull: Pull,
  refs: { base: string; head: string },
): Promise<Action | undefined> {
  const { handOver, decide } = f;
  const gate = await s.gates.gate({
    tracker: w.at,
    mergeBase: refs.base,
    head: refs.head,
    branch: pull.branch,
    base: w.base,
    root: s.cwd,
    issue: s.issue,
    workerEnv: workerEnv(s.config.deliver),
  });
  if (gate.result === 'pass') return undefined;
  // an invalid config or no worktree: the change is not judged, no round starts
  if (gate.result !== 'fail' || typeof gate.evidence.output !== 'string')
    return decide('gate', gate);
  const limit = s.gates.limits({ events: s.all, issue: s.issue, kind: 'fix', repo: s.repo });
  if (limit.result === 'owner')
    return handOver(`${limit.reason} (gate: ${gate.reason})`, 'limits', {
      endClass: 'owner-decides',
      head: refs.head,
    });
  return fixRound(s, f, w, limit, pull, `gate: ${gate.reason}`, {
    reviewFile: gateReviewFile(s, limit, gate),
  });
}

/** The review finished: verdict, guard, merge, each a gate; only the commit of this round is merged. */
async function reviewed(s: LeafState, f: Flow, w: StepAt): Promise<Action> {
  const { cd, at } = w;
  const head = String(cd.head);
  // a round of two reviewers is judged by its merged verdict
  const verdictFile = String(cd.mergedFile ?? cd.verdictFile);
  // the hash the round recorded of that file: without one the merge gate merges nothing (ADR 0013)
  const round = ofType(s, 'step.finished').find(
    (event) => stepName(event) === w.name.replace(/-second$/, '') && w.after(event),
  );
  const sha256 = fieldsOf(round, 'deliver').verdictSha256;
  const pull: Pull = { id: Number(cd.number), title: '', url: String(cd.pr), branch: '' };
  s.merge = { at, pull, head };
  const merging = ofType(s, 'step.started').find(
    (event) => stepName(event) === 'merge' && w.after(event),
  );
  if (!merging) {
    const stop = await toMerge(s, f, w, pull, verdictFile);
    if (stop) return stop;
  }
  const inQueue = queuedEvent(s.all, s.issue, s.repo) !== undefined;
  // a merge that began waits too while another issue is in the merge queue: one at a time
  const busy = merging && !inQueue ? waitForMerge(s) : undefined;
  if (busy) return busy;
  // a merge that began runs the merge gate only: it checks the verdict and the guard itself
  const mergeStart = merging ?? s.all.at(-1)!;
  const inMerge = (s.now() - (Date.parse(String(mergeStart.ts)) || s.now())) / 1000;
  const merge = await s.gates.mergeApproved([
    String(pull.id),
    head,
    '--verdict',
    verdictFile,
    ...(typeof sha256 === 'string' ? ['--verdict-sha256', sha256] : []),
    '--tracker',
    at.name,
    ...(inMerge > UNREPORTED_OK_S ? ['--unreported-ok'] : []),
    ...(inQueue ? ['--queued'] : []),
  ]);
  return mergeWord(s, f, w, merge);
}

/**
 * Before the merge: a `changes` verdict starts a fix round while the limits gate allows one; another issue of the run in
 * its merge makes this one wait; then the verdict and the guard decide. `undefined`: the merge step has begun.
 */
async function toMerge(
  s: LeafState,
  f: Flow,
  w: StepAt,
  pull: Pull,
  verdictFile: string,
): Promise<Action | undefined> {
  const { handOver, decide } = f;
  const { at, cd } = w;
  const head = String(cd.head);
  const verdict = s.gates.verifyVerdict({
    content: readIfThere(verdictFile),
    reviewedHead: head,
    prHead: at.compareRefs(pull).head,
  });
  const { findings, unmet } = verdict.evidence;
  if (verdict.result === 'fail' && Array.isArray(findings)) {
    // the review asks for changes: a fix round while the limits gate allows one
    const limit = s.gates.limits({ events: s.all, issue: s.issue, kind: 'fix', repo: s.repo });
    if (limit.result === 'owner') {
      const line = findingsLine({
        verdict: 'changes',
        findings,
        unmet: Array.isArray(unmet) ? unmet : [],
      } as Verdict);
      // the findings are text of an agent: it never ends the reason, whose ending decides about a hand-over
      return handOver(`${limit.reason} (${line})`, 'limits', { endClass: 'owner-decides' });
    }
    return fixRound(s, f, w, limit, { ...pull, branch: String(cd.branch) }, '', {
      reviewFile: verdictFile,
    });
  }
  const busy = waitForMerge(s);
  if (busy) return busy;
  const stop =
    decide('verify-verdict', verdict) ??
    decide('guard', await s.gates.guard([String(pull.id), '--head', head, '--tracker', at.name]));
  if (stop) return stop;
  s.emit('step.started', {
    task: s.task,
    step: { name: 'merge', text: `merge of ${head}` },
    deliver: { head },
  });
  return undefined;
}

/** The wait for another issue of the run that is in its merge; `undefined`: none is. */
function waitForMerge(s: LeafState): Action | undefined {
  const busy = s.input.merging?.();
  if (busy === undefined) return undefined;
  return {
    do: 'wait-any',
    handles: [],
    timeout: BACKOFF_S.min,
    why: `merge: waits for the merge of #${busy}`,
  };
}

/** The word of the merge gate: merged, a fix round for a conflict or a red check, a wait, or an end. */
async function mergeWord(s: LeafState, f: Flow, w: StepAt, merge: GateResult): Promise<Action> {
  const { decide } = f;
  const { at, pull, head } = s.merge!;
  const queued = recordQueued(s, merge);
  const raised = merge.evidence.raised === true || fieldsOf(queued, 'deliver').raised === true;
  const mergedHere = { deliver: { merged: head, ...(raised && { raised: true }) } };
  if (merge.result !== 'pass' && merge.result !== 'retry') {
    // merged meanwhile (by an attempt before this call, or by a person): delivered, whatever the word says now
    let now: ReturnType<Tracker['gate']> | undefined;
    try {
      now = at.gate(pull, { queued: queued !== undefined });
    } catch {
      // unknown is not merged
    }
    if (now?.state === 'merged') {
      s.emit(
        'step.finished',
        {
          task: s.task,
          step: { name: 'merge', text: 'already merged' },
          // the queue merged what this run added
          ...(queued && now.head === head && mergedHere),
        },
        'success',
      );
      return finishMerged(s, f);
    }
  }
  if (merge.result === 'fail' && merge.evidence.removed !== undefined)
    return queueFix(s, f, w, merge);
  if (merge.result === 'fail' && merge.evidence.conflict === true)
    return conflictFix(s, f, w, merge);
  if (merge.result === 'fail' && Array.isArray(merge.evidence.red)) {
    const again = rerunOnce(s, merge.reason);
    if (again) return again;
    const fixing = await redFix(s, f, w, merge);
    if (fixing) return fixing;
  }
  const notMerged = decide('merge-approved', merge);
  if (notMerged) return notMerged;
  // the gate names the commit only when this call merged it, not for an `already merged` pull request
  const performed = merge.evidence.sha === head;
  s.emit(
    'step.finished',
    {
      task: s.task,
      step: { name: 'merge', text: merge.reason },
      ...(performed && mergedHere),
    },
    'success',
  );
  return finishMerged(s, f);
}

/**
 * A conflict at the merge: a fix round whose brief says to merge the base, while the limits gate allows one, guarded
 * as every session on an open pull request.
 */
async function conflictFix(s: LeafState, f: Flow, w: StepAt, merge: GateResult): Promise<Action> {
  const { handOver, waitOrEnd } = f;
  const { at, cd, base } = w;
  const { pull } = s.merge!;
  // as the loop: the gate is read first; a conflict gone by now sends the same reviewed head to the merge gate
  // again (a wait of the retry limit), never a fix round
  let now: ReturnType<Tracker['gate']> | undefined;
  try {
    now = at.gate(pull);
  } catch {
    // a failing read is no verdict: no session, the merge gate reads it again
  }
  if (now?.state !== 'conflict')
    return waitOrEnd('merge-approved', {
      result: 'retry',
      reason: `the conflict is gone (${merge.reason}): the same head again`,
      evidence: {},
    });
  const limit = s.gates.limits({ events: s.all, issue: s.issue, kind: 'update', repo: s.repo });
  if (limit.result === 'owner')
    return handOver(`${merge.reason} (no update left: ${UPDATE_ROUNDS} per run)`, 'limits', {
      endClass: 'owner-decides',
    });
  return fixRound(s, f, w, limit, { ...pull, branch: String(cd.branch) }, `conflict with ${base}`, {
    conflict: true,
  });
}

/**
 * The merge queue removed the pull request: for a failed check of the merge group or a conflict an update round, while
 * the limits gate allows one (counted with the conflicts with the base). Any other reason, or a failed check nobody can
 * name, sets it aside: no worker starts for what a person or the queue itself did.
 */
async function queueFix(s: LeafState, f: Flow, w: StepAt, merge: GateResult): Promise<Action> {
  const { handOver, waitOrEnd } = f;
  const { pull, at } = s.merge!;
  const { cause } = merge.evidence;
  const setAside = () =>
    handOver(merge.reason, 'merge-approved', { endClass: 'owner-decides', word: merge.result });
  if (cause !== 'checks' && cause !== 'conflict') return setAside();
  const limit = s.gates.limits({ events: s.all, issue: s.issue, kind: 'update', repo: s.repo });
  if (limit.result === 'owner')
    return handOver(`${QUEUE_REMOVED} (no update left: ${UPDATE_ROUNDS} per run)`, 'limits', {
      endClass: 'owner-decides',
    });
  const open: Pull = { ...pull, branch: String(w.cd.branch) };
  if (cause === 'conflict')
    return fixRound(s, f, w, limit, open, 'conflict in the merge queue', { conflict: true });
  let failed: ReturnType<Tracker['queueFailedChecks']>;
  try {
    failed = at.queueFailedChecks(pull);
  } catch (error) {
    const reason = `checks of the merge group not read: ${String((error as Error)?.message ?? error).split('\n')[0]}`;
    return waitOrEnd('merge-approved', { result: 'retry', reason, evidence: { error: reason } });
  }
  if (failed.length === 0) return setAside();
  const names = failed.map((c) => c.name);
  return fixRound(s, f, w, limit, open, `red in the merge queue: ${names.join(', ')}`, {
    reviewFile: queueReviewFile(s, w.base, limit, failed),
    queueRed: names,
  });
}

/**
 * A check that is red on the head of the pull request: a fix round whose review file holds the failed job log, unless
 * every red check is red on the base too (not caused by this change: no round, the gate's word stands) or the base
 * cannot be read. The new head goes to a review round of its own once the checks are green.
 */
async function redFix(
  s: LeafState,
  f: Flow,
  w: StepAt,
  merge: GateResult,
): Promise<Action | undefined> {
  const { handOver } = f;
  const { at, cd, base } = w;
  const { pull } = s.merge!;
  const found = redOnHead(at, pull, merge);
  if (!found) return undefined;
  const limit = s.gates.limits({ events: s.all, issue: s.issue, kind: 'red', repo: s.repo });
  if (limit.result === 'owner')
    return handOver(
      `${merge.reason} (no round left for a red check: ${RED_ROUNDS} per run)`,
      'limits',
      {
        endClass: 'owner-decides',
      },
    );
  const file = redReviewFile(s, base, limit, found);
  return fixRound(
    s,
    f,
    w,
    limit,
    { ...pull, branch: String(cd.branch) },
    `red: ${found.red.join(', ')}`,
    {
      reviewFile: file,
      red: true,
    },
  );
}
