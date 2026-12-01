// A scripted host for the step script of deliver-lead: it answers each action from a scenario, as an adapter of
// host-verbs.md would, and makes each worker do its part over the fake tracker of the loop tests ($FAKE_DIR): the
// implementer opens the pull request (`pr-<issue>`) and writes its result file, a later implementer (a fix round or
// a restart) pushes a new head (`head-<pull>`, read by a `shared` fake tracker), the reviewer writes its verdict file
// for the commit it was started at.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
  /** Blocked first: the lead's answer to its question; after `sent` the worker finishes as `state` says. */
  blocked?: 'sent' | 'owner';
  /** Blocked: its question (default `which option?`). */
  question?: string;
  /** Implementer: writes no result file. */
  noResult?: boolean;
  /** Blocked: it asks again after every answer, each time after this many seconds. */
  asksAgainAfter?: number;
  /** Implementer: no pull request is opened. */
  noPull?: boolean;
  /** A later implementer: pushes nothing to the pull request. */
  noPush?: boolean;
  /** Implementer: the conflict a test marked (`conflict-<pull>`) is gone after it, as after a revert on the base. */
  clearsConflict?: boolean;
  /** `error`: the host ended the worker at the session limit. */
  timedOut?: boolean;
  /** Implementer: the risk level of its result file (default `low`). */
  risk?: string;
  /** Reviewer: the verdict it writes (default `approve`); `none` writes no file. */
  verdict?: 'approve' | 'changes' | 'none';
  /** Reviewer: the review text of its verdict file (`--no-comment`). */
  comment?: string;
};
/** Per role one script, or one per start of that role (the last one repeats). */
export type HostScenario = {
  implementer?: WorkerScript | WorkerScript[];
  reviewer?: WorkerScript | WorkerScript[];
  /** The text of every final report: a claim the flow must not act on. */
  report?: string;
};

type Start = Extract<Action, { do: 'start-worker' }>;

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
    /** What the workers do; for a run of several issues, by the issue of the worker. */
    scenario?: HostScenario | ((issue: number) => HostScenario);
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
  const workers = new Map<string, { start: Start; script: WorkerScript; blocked: boolean }>();
  /** The starts of each role, per issue: the host reads the issue from the worker name `issue-<n>-<step>`. */
  const starts = new Map<number, { implementer: number; reviewer: number }>();
  const issueOf = (start: Start) => Number(/^issue-(\d+)-/.exec(start.name)![1]);
  const of = (issue: number) => (typeof scenario === 'function' ? scenario(issue) : scenario);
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
      const issue = issueOf(action);
      const count = starts.get(issue) ?? { implementer: 0, reviewer: 0 };
      starts.set(issue, count);
      const scripts = [of(issue)[action.role] ?? {}].flat();
      const script = scripts[Math.min(count[action.role], scripts.length - 1)]!;
      count[action.role] += 1;
      workers.set(handle, { start: action, script, blocked: script.blocked !== undefined });
      result = { handle, name: action.name };
    } else if (action.do === 'wait-any') {
      if (action.handles.length === 0) {
        onWait?.(action.timeout);
        result = { state: 'timeout' };
        continue;
      }
      const handle = pick(action.handles);
      const worker = workers.get(handle);
      if (!worker) throw new Error(`wait-any for ${handle}, a worker this host never started`);
      if (worker.blocked) {
        if (worker.script.asksAgainAfter) onWait?.(worker.script.asksAgainAfter);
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
        work(worker.start, worker.script, fakeDir, issue, starts.get(issue)!.implementer);
      result = {
        handle,
        state,
        ...(worker.script.failure && { failure: worker.script.failure }),
        ...(worker.script.timedOut && { timedOut: true }),
      };
    } else if (action.question !== undefined) {
      const worker = workers.get(action.handle)!;
      worker.blocked = worker.script.asksAgainAfter !== undefined;
      result = { handle: action.handle, answer: worker.script.blocked, question: action.question };
    } else {
      const report = path.join(fakeDir, `${action.handle}.report.md`);
      const claim = of(issueOf(workers.get(action.handle)!.start)).report;
      writeFileSync(report, claim ?? `outcome: succeeded\n`);
      result = { handle: action.handle, report };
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
  if (worker.role === 'implementer') {
    if (!script.noPull) writeFileSync(path.join(fakeDir, `pr-${issue}`), '');
    if (script.clearsConflict)
      rmSync(path.join(fakeDir, `conflict-${100 + issue}`), { force: true });
    // a later implementer pushes to the pull request
    if (implementers > 1 && !script.noPush)
      writeFileSync(path.join(fakeDir, `head-${100 + issue}`), `fade0${implementers}`);
    if (script.noResult) return;
    const file = worker.env.DELIVER_RESULT_FILE!;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ risk: { level: script.risk ?? 'low' } }));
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
