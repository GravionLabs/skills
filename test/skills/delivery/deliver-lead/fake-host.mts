// A scripted host for the step script of deliver-lead: it answers each action from a scenario, as an adapter of
// host-verbs.md would, and makes each worker do its part over the fake tracker of the loop tests ($FAKE_DIR): the
// implementer opens the pull request (`pr-<issue>`) and states its risk in it, a later implementer (a fix round or
// a restart) pushes a new head (`head-<pull>`, read by a `shared` fake tracker), the reviewer writes its verdict file
// for the commit it was started at.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Scenario } from '../deliver/tracker/fake.mts';
import type { TriageStart } from '../../../../skills/delivery/deliver-lead/scripts/triage-flow.mts';
import type {
  Action,
  Report,
  StepResult,
} from '../../../../skills/delivery/deliver-lead/scripts/leaf.mts';

/** What one worker does: its final state (default `done`) and its file. */
export type WorkerScript = {
  state?: StepResult['state'];
  /** `error`: the loop around the driver names a harness failure. */
  failure?: StepResult['failure'];
  /** Blocked at a question: it never finishes on its own. */
  blocked?: boolean;
  /** Blocked: its question (default `which option?`). */
  question?: string;
  /** `done` without a report. */
  noReport?: boolean;
  /** Implementer: the pull request has no `## Risk` section. */
  noRisk?: boolean;
  /** Implementer: no pull request is opened. */
  noPull?: boolean;
  /** A later implementer: pushes nothing to the pull request. */
  noPush?: boolean;
  /** Implementer: the conflict a test marked (`conflict-<pull>`) is gone after it, as after a revert on the base. */
  clearsConflict?: boolean;
  /** `error`: the host ended the worker at the session limit. */
  timedOut?: boolean;
  /** Implementer: the level of `## Risk` of the pull request (default `low`; a later one: unchanged). */
  risk?: string;
  /** Implementer: more lines of `## Risk` (a `Lowered:` sentence). */
  riskExtra?: string;
  /** Reviewer: the verdict it writes (default `approve`); `none` writes no file. */
  verdict?: 'approve' | 'changes' | 'none';
  /** Reviewer: the review text of its verdict file (`--no-comment`). */
  comment?: string;
  /** Triage: what the worker writes to its result file (an object as JSON, a string as it is); none writes no file. */
  result?: Record<string, unknown> | string;
  /** Loop member: the leaves of its repository the loop closes, as merged ones. */
  close?: number[];
  /** Loop member: the label the loop leaves on a leaf, by number (`agent:handover`, a hold label). */
  hold?: Record<number, string>;
  /** Loop member: the exit code of the loop its report names (a line `exit code: <n>`). */
  exitCode?: number;
  /** What the host knows of the session: its id, the harness and model it ran and its usage (#1365). */
  session?: StepResult['session'];
  harness?: StepResult['harness'];
  model?: StepResult['model'];
  usage?: StepResult['usage'];
};
/** Per role one script, or one per start of that role (the last one repeats). */
export type HostScenario = {
  implementer?: WorkerScript | WorkerScript[];
  reviewer?: WorkerScript | WorkerScript[];
  /** The worker of a triage case (an Objective run). */
  triage?: WorkerScript | WorkerScript[];
  /** The worker that runs `deliver-loop --feature` of a Feature (an Objective run, a `loop` repository). */
  'loop-member'?: WorkerScript | WorkerScript[];
  /** The text of every final report: a claim the flow must not act on. */
  report?: string;
};

type Start = Extract<Action, { do: 'start-worker' }> | TriageStart;

/** Runs the lead until it ends: `step` is one call of the step script with the outcome of the previous verb. */
export async function runLead(
  step: (result: StepResult | undefined) => Promise<Action>,
  {
    fakeDir,
    scenario = {},
    max = 40,
    onWait,
    prefix = '',
    pick = (handles: string[]) => handles[0]!,
  }: {
    fakeDir: string;
    /**
     * What the workers do; for a run of several issues, by the issue of the worker and the `repo` of its start (an
     * Objective run).
     */
    scenario?: HostScenario | ((issue: number, repo?: string) => HostScenario);
    max?: number;
    /** A wait without handles: the host lets `timeout` seconds pass. */
    onWait?: (timeout: number) => void;
    /** The start of every handle: a second host (a resumed lead) names its workers apart from the first. */
    prefix?: string;
    /** Which of several waited-for workers answers first (default the first one). */
    pick?: (handles: string[]) => string;
  },
  /** Called after each action with the call that returns it again (a repeated call); a test checks it. */
  onRepeat?: (action: Action, again: () => Promise<Action>) => Promise<void>,
): Promise<{ actions: Action[]; report: Report }> {
  const workers = new Map<string, { start: Start; script: WorkerScript }>();
  /**
   * The starts of each role, per leaf: the host reads the issue from the worker name `#<n> <step>` and the repository
   * from `repo` of the start.
   */
  const starts = new Map<string, Record<Start['role'], number>>();
  const issueOf = (start: Start) => Number(/^#(\d+) /.exec(start.name)![1]);
  const leafOf = (start: Start) => `${start.repo ?? ''}#${issueOf(start)}`;
  const of = (start: Start) =>
    typeof scenario === 'function' ? scenario(issueOf(start), start.repo) : scenario;
  const actions: Action[] = [];
  let result: StepResult | undefined;
  for (let i = 0; i < max; i++) {
    const answered = result;
    const action = await step(answered);
    actions.push(action);
    await onRepeat?.(action, () => step(answered));
    if (action.do === 'end') return { actions, report: action.report };
    if (action.do === 'start-worker') {
      const handle = `${prefix}w${workers.size + 1}-${action.role}`;
      const leaf = leafOf(action);
      const count = starts.get(leaf) ?? {
        implementer: 0,
        reviewer: 0,
        triage: 0,
        'loop-member': 0,
      };
      starts.set(leaf, count);
      const scripts = [of(action)[action.role] ?? {}].flat();
      const script = scripts[Math.min(count[action.role], scripts.length - 1)]!;
      count[action.role] += 1;
      workers.set(handle, { start: action, script });
      result = { handle, name: action.name };
    } else {
      if (action.handles.length === 0) {
        onWait?.(action.timeout);
        result = { state: 'timeout' };
        continue;
      }
      const handle = pick(action.handles);
      const worker = workers.get(handle);
      if (!worker) throw new Error(`wait-any for ${handle}, a worker this host never started`);
      if (worker.script.blocked) {
        result = { handle, state: 'blocked', question: worker.script.question ?? 'which option?' };
        continue;
      }
      const state = worker.script.state ?? 'done';
      // a worker that does not finish lets the whole wait pass
      if (state === 'timeout') onWait?.(action.timeout);
      // the time of a wait for several workers passed: it names none of them
      if (state === 'timeout' && action.handles.length > 1) {
        result = { state };
        continue;
      }
      const issue = issueOf(worker.start);
      if (state === 'done')
        work(
          worker.start,
          worker.script,
          fakeDir,
          issue,
          starts.get(leafOf(worker.start))!.implementer,
        );
      let report: string | undefined;
      if (state === 'done' && !worker.script.noReport) {
        report = path.join(fakeDir, `${handle}.report.md`);
        writeFileSync(
          report,
          of(worker.start).report ??
            (worker.script.exitCode !== undefined
              ? `exit code: ${worker.script.exitCode}\nmerged 1, aside 0\n`
              : `outcome: succeeded\n`),
        );
      }
      result = {
        handle,
        state,
        ...(report && { report }),
        ...(worker.script.session && { session: worker.script.session }),
        ...(worker.script.harness && { harness: worker.script.harness }),
        ...(worker.script.model && { model: worker.script.model }),
        ...(worker.script.usage && { usage: worker.script.usage }),
        ...(worker.script.failure && { failure: worker.script.failure }),
        ...(worker.script.timedOut && { timedOut: true }),
      };
    }
  }
  throw new Error(`no end after ${max} actions`);
}

function work(
  worker: Start,
  script: WorkerScript,
  fakeDir: string,
  issue: number,
  implementers: number,
): void {
  // a worker in another repository: the files of its pull request are those of that repository (`perRepo`)
  const pullFile = (name: string) =>
    path.join(fakeDir, worker.repo ? `${worker.repo.replace('/', '.')}.${name}` : name);
  if (worker.role === 'implementer') {
    if (!script.noPull) writeFileSync(pullFile(`pr-${issue}`), '');
    if (script.clearsConflict) rmSync(pullFile(`conflict-${100 + issue}`), { force: true });
    // a later implementer pushes to the pull request
    if (implementers > 1 && !script.noPush)
      writeFileSync(pullFile(`head-${100 + issue}`), `fade0${implementers}`);
    // `## Risk` of the pull request; a later implementer without a level of its own leaves the body as it is
    if (script.noRisk) writeFileSync(pullFile(`body-${100 + issue}`), '## Summary\n\nchange\n');
    else if (script.risk !== undefined || implementers === 1)
      writeFileSync(
        pullFile(`body-${100 + issue}`),
        `## Risk\n\nLevel: ${script.risk ?? 'low'}. x. Backout: revert.\n${script.riskExtra ?? ''}`,
      );
    return;
  }
  if (worker.role === 'loop-member') {
    // the loop closes or holds the leaves of its Feature on the tracker of its repository
    const file = path.join(fakeDir, 'scenario.json');
    const value: Scenario = JSON.parse(readFileSync(file, 'utf8'));
    const issues = value.repositories?.[worker.repo ?? '']?.issues ?? [];
    for (const number of script.close ?? []) {
      const found = issues.find((i) => i.number === number);
      if (found) found.state = 'closed';
    }
    for (const [number, label] of Object.entries(script.hold ?? {})) {
      const found = issues.find((i) => i.number === Number(number));
      if (found) found.labels = [...(found.labels ?? []), label];
    }
    writeFileSync(file, JSON.stringify(value));
    return;
  }
  if (worker.role === 'triage') {
    if (script.result === undefined) return;
    const file = worker.env.DELIVER_TRIAGE_FILE!;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      typeof script.result === 'string' ? script.result : JSON.stringify(script.result),
    );
    return;
  }
  const verdict = script.verdict ?? 'approve';
  if (verdict === 'none') return;
  const file = worker.env.DELIVER_REVIEW_FILE!;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({
      verdict,
      findings:
        verdict === 'changes' ? [{ severity: 'blocking', file: 'src/a.ts', summary: 'bug' }] : [],
      unmet: [],
      head: worker.head,
      ...(script.comment !== undefined && { comment: script.comment }),
    }),
  );
}
