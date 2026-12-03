// The triage of the Objective step (#1279): one `deliver-triage` worker per attention case of the run, as the loop's
// Objective run has it (`triage` in run-repository.mts). A case is a leaf whose leaf flow ended in this run with the
// class `owner-decides` or `failed` (kind `handover`), or an open leaf the plan holds for the label `needs-decision`.
// The classes `owner-merges` and `refused` are the owner's and get no worker.
//
// The state is the events of the run, never memory: `deliver.triage.started` is written (after the case file) before
// the `start-worker` action is returned, `deliver.worker` (role `triage`) keeps the handle, `deliver.triage.done`
// ends the case and carries the lines the report lists (`triaged`, `needsYou`) and the `job` of a re-run. A repeated
// call with the same result writes nothing and returns the same action. A triage worker never gets a second try:
// `blocked`, `error`, `gone`, a timeout, an invalid or missing result and every action the lead refuses give
// `needs-owner`. Never merges, never writes an `agent:*` label (`Tracker.removeLabel` refuses one).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Tone } from '../../deliver/scripts/events.mts';
import type { RunEvent } from '../../deliver/scripts/gates/limits.mts';
import { promptPath } from '../../deliver/scripts/process.mts';
import { reviewSettings } from '../../deliver/scripts/review.mts';
import { type ConfigLayer, type HarnessName } from '../../deliver/scripts/resolve-model.mts';
import { sessionModels } from '../../deliver/scripts/session-models.mts';
import type { Item, Tracker } from '../../deliver/scripts/tracker.mts';
import {
  ANSWER_MARKER,
  type Triage,
  type TriageCase,
  answerComment,
  caseKey,
  caseSlug,
  parseTriage,
  preparedText,
} from '../../deliver/scripts/triage.mts';
import { type FrontierResult, fieldsOf, oneLine, sameRepo } from './frontier.mts';
import { type Action, GUARD_BRIEF, SCRATCH_BRIEF, SESSION_BUDGET_S, fileBrief } from './leaf.mts';
import { skillBrief } from './skill-path.mts';

/** A hand-over of these reasons is the owner's (deliver-triage, Limits), as `OWNER_ONLY` of run-repository.mts. */
const OWNER_ONLY = ['deliver.protected-paths', 'deliver.merge-risk'];
const OWNER_OPTIONS = ['Decide the case yourself'];

type Wait = Extract<Action, { do: 'wait-any' }>;
/** The start of a triage worker: a `start-worker` of the role `triage` (the leaf flow has no such role). */
export type TriageStart = Omit<Extract<Action, { do: 'start-worker' }>, 'role'> & {
  role: 'triage';
};
type Start = TriageStart;

export type TriageFlowInput = {
  /** The events of the run, kept current by the writer of the caller. */
  all: RunEvent[];
  /** Writes an event of the repository `repo` into the one run file; the caller's `all` holds it afterwards. */
  emit: (type: string, body: Record<string, unknown>, tone: Tone, repo: string) => void;
  trackerFor: (repo: string) => Tracker;
  /** The folder of the run files of a repository (`<run folder>/<owner>/<repo>`). */
  dirOf: (repo: string) => string;
  base: string;
  now: () => number;
  sessionSeconds?: number;
  layers?: ConfigLayer[];
  /** `deliver.harness` and `deliver.review` of the lead's checkout. */
  config?: { deliver?: { harness?: string; review?: unknown } };
  reviewHarness?: HarnessName;
};

/** The name of the worker of a case: `#<n> triage`. */
const nameOf = (kase: { issue?: number }): string => `#${kase.issue} triage`;

/** One case of the run, from its events. */
type CaseState = {
  key: string;
  repo: string;
  kind: TriageCase['kind'];
  issue: number;
  worker?: RunEvent;
  done?: RunEvent;
};

export function triageFlow(input: TriageFlowInput) {
  const { all, now } = input;
  const budget = input.sessionSeconds ?? SESSION_BUDGET_S;
  const caseFile = (kase: TriageCase) =>
    path.join(input.dirOf(kase.repo), `${caseSlug(kase)}.case.json`);
  const resultFile = (kase: TriageCase) =>
    path.join(input.dirOf(kase.repo), `${caseSlug(kase)}.result.json`);
  const keyOf = (d: Record<string, unknown>) =>
    caseKey({
      repo: String(d.repo),
      kind: d.case as TriageCase['kind'],
      issue: Number(d.issue),
    } as TriageCase);

  /** The cases of the run in the order of their start, each with its worker and its end. */
  const states = (): CaseState[] => {
    const found = new Map<string, CaseState>();
    for (const event of all) {
      const d = fieldsOf(event, 'deliver');
      if (event.type === 'deliver.triage.started')
        found.set(keyOf(d), {
          key: keyOf(d),
          repo: String(d.repo),
          kind: d.case as TriageCase['kind'],
          issue: Number(d.issue),
        });
      else if (event.type === 'deliver.triage.done') {
        const state = found.get(keyOf(d));
        if (state) state.done = event;
      } else if (event.type === 'deliver.worker' && d.role === 'triage') {
        const state = [...found.values()].find(
          (s) => s.issue === Number(d.issue) && sameRepo(s.repo, String(d.repo)),
        );
        if (state && !state.worker) state.worker = event;
      }
    }
    return [...found.values()];
  };
  const open = () => states().filter((state) => !state.done);

  const readCase = (state: CaseState): TriageCase | undefined => {
    try {
      return JSON.parse(
        readFileSync(path.join(input.dirOf(state.repo), `${slugOf(state)}.case.json`), 'utf8'),
      );
    } catch {
      return undefined;
    }
  };
  const slugOf = (state: CaseState) =>
    caseSlug({ kind: state.kind, issue: state.issue } as TriageCase);

  /** The model of the role `triage`, on the review harness as in the loop. */
  const model = () => {
    const harness = (input.config?.deliver?.harness ?? 'claude') as HarnessName;
    const settings = reviewSettings({
      flags: {},
      config: input.config?.deliver?.review,
      implementer: { harnessName: harness },
    });
    const reviewHarness = input.reviewHarness ?? (settings.harnessName as HarnessName);
    const { model: name, tier } = sessionModels({
      layers: input.layers ?? [],
      harness,
      reviewHarness,
    }).triage;
    return { model: name, tier, ...(settings.effort && { effort: settings.effort }) };
  };

  /** The `start-worker` action of a case, rebuilt from its case file: a repeated call returns the same one. */
  const startOf = (state: CaseState, kase: TriageCase): Start => {
    const result = resultFile(kase);
    const picked = model();
    const command = `/deliver-triage --case ${promptPath(caseFile(kase))} --result ${promptPath(result)}`;
    return {
      do: 'start-worker',
      role: 'triage',
      name: nameOf(state),
      brief: [
        `Judge the ${kase.kind} case of issue #${state.issue} of ${state.repo} in this worktree, detached at ${input.base}.`,
        GUARD_BRIEF,
        SCRATCH_BRIEF,
        ...skillBrief('deliver-triage', command, []),
        `Write the result as JSON to ${result} (DELIVER_TRIAGE_FILE): exactly one action, as the skill says.`,
        fileBrief(result),
        'Read-only: never edit (that draft is the one exception), push, merge, comment, label or re-run a job; the lead applies the result.',
        'End with a final report: the action and the file.',
      ].join('\n'),
      branch: input.base,
      base: input.base,
      model: picked.model,
      tier: picked.tier,
      ...(picked.effort && { effort: picked.effort }),
      repo: state.repo,
      env: { DELIVER_TRIAGE_FILE: result },
    };
  };

  /** Starts the case once: its case file, then `deliver.triage.started`. Returns whether it was new. */
  function start(kase: TriageCase): boolean {
    const key = caseKey(kase);
    if (states().some((state) => state.key === key)) return false;
    mkdirSync(input.dirOf(kase.repo), { recursive: true });
    writeFileSync(caseFile(kase), `${JSON.stringify(kase, null, 2)}\n`);
    rmSync(resultFile(kase), { force: true });
    input.emit(
      'deliver.triage.started',
      {
        deliver: {
          repo: kase.repo,
          case: kase.kind,
          issue: kase.issue,
          ...(kase.pr && /^https?:\/\//.test(kase.pr) && { pr: kase.pr }),
        },
      },
      'info',
      kase.repo,
    );
    return true;
  }

  /** The CI jobs this run re-ran, by repository and job, from the `done` events. */
  const reran = (repo: string, job: number) =>
    all.some((event) => {
      const d = fieldsOf(event, 'deliver');
      return (
        event.type === 'deliver.triage.done' &&
        d.action === 'rerun-ci' &&
        d.job === job &&
        sameRepo(String(d.repo), repo)
      );
    });

  /** Ends the case with the action; applies what the lead may, and writes the end of the case once. */
  function finish(state: CaseState, kase: TriageCase | undefined, parsed: Triage): void {
    const label = `${state.repo}#${state.issue}`;
    const owner = (reason: string, proposed?: string): Triage => ({
      action: 'needs-owner',
      reason: proposed ? `${reason}; the triage proposed: ${proposed}` : reason,
      options: OWNER_OPTIONS,
    });
    const proposal = (result: Triage): string | undefined =>
      result.action === 'answer'
        ? `answer: ${result.answer}`
        : result.action === 'drop'
          ? `drop: ${result.reason}`
          : result.action === 'rerun-ci'
            ? `rerun-ci of job ${result.job}: ${result.reason}`
            : undefined;
    let result = parsed;
    const tracker = input.trackerFor(state.repo);
    const found = tracker.issue({ repo: state.repo, number: state.issue });
    const item: Item | undefined = found && {
      id: found.number,
      title: found.title,
      url: found.url,
      labels: found.labels,
      body: found.body,
    };
    if (!kase) result = owner('the case file is gone');
    else if (OWNER_ONLY.includes(kase.reason) && result.action !== 'draft-issue') {
      if (result.action !== 'needs-owner')
        result = owner(
          `${result.action} refused: the case is the owner's (${kase.reason})`,
          proposal(result),
        );
    } else if (result.action === 'answer' && (kase.kind !== 'needs-decision' || !item))
      result = owner(
        'answer refused: only a needs-decision of an issue is answered',
        proposal(result),
      );
    else if (result.action === 'drop' && !item)
      result = owner('drop refused: the case names no issue', proposal(result));
    else if (result.action === 'rerun-ci' && reran(state.repo, result.job))
      result = owner(
        `rerun-ci refused: job ${result.job} was re-run in this run already`,
        proposal(result),
      );
    let triaged: string | undefined;
    try {
      if (result.action === 'answer' && item) {
        // the comment is written once by its marker; the label of a hold is the only thing removed
        tracker.commentOnce(item, ANSWER_MARKER, answerComment(result));
        tracker.removeLabel(item, 'needs-decision');
        triaged = `${label} answered: needs-decision removed`;
      } else if (result.action === 'drop') {
        triaged = `${label} dropped from the run: ${oneLine(result.reason)}`;
      } else if (result.action === 'rerun-ci') {
        tracker.rerunJob(result.job, {});
        triaged = `${label} CI job ${result.job} re-run: ${oneLine(result.reason)}`;
      }
    } catch (error) {
      result = owner(
        `${result.action} not applied: ${oneLine(String((error as Error)?.message ?? error))}`,
      );
      triaged = undefined;
    }
    let needsYou: string | undefined;
    const text = kase && preparedText(kase, result);
    if (kase && text) {
      const file = path.join(input.dirOf(state.repo), `${caseSlug(kase)}.md`);
      writeFileSync(file, text);
      needsYou =
        result.action === 'draft-issue'
          ? `${label} follow-up drafted: ${oneLine(result.title)} (${file})`
          : `${label} decide: ${oneLine((result as Extract<Triage, { action: 'needs-owner' }>).reason)} (${file})`;
    } else if (!kase) {
      needsYou = `${label} decide: ${(result as Extract<Triage, { action: 'needs-owner' }>).reason}`;
    }
    input.emit(
      'deliver.triage.done',
      {
        deliver: {
          repo: state.repo,
          case: state.kind,
          issue: state.issue,
          action: result.action,
          ...(result.action === 'rerun-ci' && { job: result.job }),
          ...(triaged && { triaged }),
          ...(needsYou && { needsYou }),
        },
      },
      needsYou ? 'warning' : 'success',
      state.repo,
    );
  }

  const ownerResult = (reason: string): Triage => ({
    action: 'needs-owner',
    reason,
    options: OWNER_OPTIONS,
  });

  /**
   * Takes the result of the previous verb when it concerns a triage worker: the answer to the start of a case, or the
   * outcome of its worker. Returns `taken` (the result is the triage's, not a leaf's) and `applied` (a case ended, so
   * the plan has to be read again). A `timeout` that names no handle is also read for every running worker.
   */
  function take(result: FrontierResult | undefined): { taken: boolean; applied: boolean } {
    const none = { taken: false, applied: false };
    if (!result) return none;
    const cases = states();
    const workerOf = (handle: string | undefined) =>
      handle === undefined
        ? undefined
        : cases.find((state) => fieldsOf(state.worker, 'deliver').handle === handle);
    let applied = false;
    const timedOut = (state: CaseState) => {
      const left = budget - (now() - (Date.parse(String(state.worker?.ts ?? '')) || now())) / 1000;
      if (left > 0) return false;
      finish(state, readCase(state), ownerResult('triage failed: session timeout'));
      return true;
    };
    // the answer to a start: the handle of the worker named `#<n> triage`
    if (
      result.handle !== undefined &&
      result.state === undefined &&
      result.report === undefined &&
      result.name !== undefined
    ) {
      const known = workerOf(result.handle);
      if (known) return { taken: true, applied };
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
            repo: pending.repo,
            issue: pending.issue,
            role: 'triage',
            step: 'triage',
            handle: result.handle,
            name: nameOf(pending),
            ...(s && { session: s }),
          },
        },
        'neutral',
        pending.repo,
      );
      return { taken: true, applied };
    }
    // a start the host refused: the case goes to the owner, no second try
    if (result.handle === undefined && result.error !== undefined && result.name !== undefined) {
      const pending = open().find((state) => !state.worker && nameOf(state) === result.name);
      if (!pending) return none;
      finish(
        pending,
        readCase(pending),
        ownerResult(`triage failed: did not start (${oneLine(result.error)})`),
      );
      return { taken: true, applied: true };
    }
    const mine = workerOf(result.handle);
    if (mine) {
      if (mine.done) return { taken: true, applied };
      if (result.state === 'timeout') applied = timedOut(mine);
      else if (result.state === 'done') {
        const kase = readCase(mine);
        let content: string | undefined;
        if (kase && existsSync(resultFile(kase))) content = readFileSync(resultFile(kase), 'utf8');
        finish(mine, kase, parseTriage(content));
        // a succeeded worker whose result was read: its terminal is closed (host-verbs.md, Closing a worker)
        input.emit(
          'deliver.closed',
          { deliver: { ...fieldsOf(mine.worker, 'deliver'), repo: mine.repo } },
          'neutral',
          mine.repo,
        );
        applied = true;
      } else if (['blocked', 'error', 'gone'].includes(String(result.state))) {
        const why =
          result.state === 'error' && result.timedOut
            ? 'session timeout'
            : `the worker ended without a result (${result.state})`;
        finish(mine, readCase(mine), ownerResult(`triage failed: ${why}`));
        applied = true;
      }
      return { taken: true, applied };
    }
    // the time of a wait that names no worker passed: every running worker decides by its own clock
    if (result.state === 'timeout' && result.handle === undefined)
      for (const state of open()) if (state.worker && timedOut(state)) applied = true;
    return { taken: false, applied };
  }

  /** The start of the first case whose worker has not been started yet. */
  const pending = (): Start | undefined => {
    for (const state of open()) {
      if (state.worker) continue;
      const kase = readCase(state);
      if (kase) return startOf(state, kase);
      // the case file is gone: nothing to judge
      finish(state, undefined, ownerResult('the case file is gone'));
    }
    return undefined;
  };

  /** One wait for each running worker, within its session budget. */
  const waits = (): Wait[] =>
    open().flatMap((state) => {
      if (!state.worker) return [];
      const left = budget - (now() - (Date.parse(String(state.worker.ts ?? '')) || now())) / 1000;
      return [
        {
          do: 'wait-any' as const,
          handles: [String(fieldsOf(state.worker, 'deliver').handle)],
          timeout: Math.max(60, Math.ceil(left)),
        },
      ];
    });

  /** The report lines of the cases that ended, in the order of their ends, and the leaves a `drop` took out. */
  const outcome = () => {
    const triaged: string[] = [];
    const needsYou: string[] = [];
    const dropped = new Set<string>();
    for (const event of all) {
      if (event.type !== 'deliver.triage.done') continue;
      const d = fieldsOf(event, 'deliver');
      if (typeof d.triaged === 'string') triaged.push(d.triaged);
      if (typeof d.needsYou === 'string') needsYou.push(d.needsYou);
      if (d.action === 'drop') dropped.add(`${String(d.repo).toLowerCase()}#${Number(d.issue)}`);
    }
    return { triaged, needsYou, dropped };
  };

  return { start, take, pending, waits, outcome, busy: () => open().length > 0 };
}
