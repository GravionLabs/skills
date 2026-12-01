// The leaf flow of deliver-lead (ADR 0012): one PBI or Bug is implemented, reviewed, guarded and merged. `leafStep` is
// stateless: every call reads the run's agent-events (and the tracker), runs the gate scripts of the sibling skill
// `deliver` and returns the one host verb (references/host-verbs.md of `deliver`) the lead executes next, or `end`.
// The lead passes the outcome of that verb back as `result`. Every event is written before the verb it records is
// returned, so a lead that ends after any action resumes from the events without repeating a step. Each branch is
// chosen by a gate word (or the lead's `answer` to a blocked worker), never by a worker's report.
//
// Events of the task `issue-<n>` (profile deliver@2), in this order on the pass path:
//   task.started; step.started `implement` (`deliver`: role, base, branch, model, result file, merged-meanwhile file);
//   deliver.worker (the handle of the started worker); step.finished `implement`; step.started `review-<n>` (`n`,
//   `deliver`: the reviewed commit `head`, the pull request, the verdict file of that round and, with a parent
//   Feature, its file); deliver.worker;
//   step.finished `review-<n>` (`review round <n>: <verdict>`, as the loop writes it); step.started (`deliver.head`)
//   and step.finished `merge`; deliver.merged; task.finished `succeeded`.
// Between them, each result of the gates merge-base, guard and merge-approved is a `deliver.gate` event without a task
// (`deliver.gate`, `deliver.result`), once per word until the next event of the task. No decision reads it.
// Off it: a `changes` verdict starts `fix-<n>` (`deliver.counted` fix, `deliver.reviewFile`), then the next review
// round; a missing verdict, a timeout, `error` or `gone` start the same step again (`deliver.counted` review or
// timeout, `deliver.attempt`; `harness` for an `error` whose `failure` is `harness`), each allowed by the limits
// gate; `retry` waits (`wait-any` without handles) and runs the same gate again; `owner` of guard, merge-approved
// or limits hands over as the loop does (`deliver.handover` or `deliver.aside`, the `agent:handover` label, one
// `deliver-handover` comment). Another word ends the task
// (task.finished `skipped`, `deliver.gate` and `deliver.result` name the gate).
// A merge the flow performed itself (`deliver.merged` of its step.finished `merge`: the commit) closes the issue when
// that pull request delivers it and nothing else will (#1245): the step.started `merge` records in `deliver.closer`,
// read before the merge, `executor` only for a base that is not the default branch and has no closing automation
// (`closesMergedIssues`); else `repository`, or `unknown` when that cannot be read. A pull request merged by anyone
// else closes nothing here; a failed close is named in the reason and the task still ends as merged.
// After a merge the tracker confirms (`cleanup`, the lead's CLI; the loop cleans up itself, #1259) the worktrees of the
// workers this run recorded and the branches it created go (`removeLeftovers`); what stays is named in the reason.
// The step.started `implement` records in `deliver.newBranch` a branch that did not exist, local or on `origin`,
// before the run started its first implementer.
// A conflict (`fail` of merge-approved, `evidence.conflict`) gets one `conflict-repair` session on the pull request
// branch (`deliver.counted` conflict, `deliver.head` the commit before it) while the limits gate allows it, guarded
// as every session on an open pull request; a new head without a conflict goes to a new review round, then the
// merge. A conflict left, no new head, a failed repair session or a second conflict set the issue aside (#1224).
// Resume (`resume`, the first call of a new lead): the step `resume` (step.started and step.finished, `deliver.restart`)
// marks where the new lead took over. A worker recorded before it belongs to the lead before and is never waited for:
// an implementer whose pull request is open goes to review, a reviewer whose verdict file is there to its verdict, any
// other starts again (`deliver.counted` timeout). A task that ended without a merge, or that has no step of a lead (a
// run of the loop), restarts (`deliver.restart`): the events before it are history, the `agent:*` label and the pull
// request decide the next step (`deliver.resumed` on the replayed steps). Times run from the resume, never from before.
// Each resume that goes on is counted (`deliver.counted` resume on its step); past the limits gate the issue is handed
// over before any worker starts or wait opens, so a lead that keeps resuming starts a bounded number of sessions.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { runOrigin } from '../../deliver/scripts/event-dir.mts';
import { reasonCode } from '../../deliver/scripts/events.mts';
import { HANDS_OFF, guardCli, riskOf } from '../../deliver/scripts/gates/guard.mts';
import {
  limits,
  readRunEvents,
  reviewRound,
  type RunEvent,
} from '../../deliver/scripts/gates/limits.mts';
import { mergeApprovedCli } from '../../deliver/scripts/gates/merge-approved.mts';
import { issueType, mergeBaseGate } from '../../deliver/scripts/gates/merge-base.mts';
import {
  type MergedMeanwhile,
  mergedMeanwhile,
} from '../../deliver/scripts/gates/merged-meanwhile.mts';
import { type GateResult, UsageError } from '../../deliver/scripts/gates/result.mts';
import { getStageGate, setStageGate } from '../../deliver/scripts/gates/stage.mts';
import { verifyVerdict } from '../../deliver/scripts/gates/verify-verdict.mts';
import {
  handoverNote,
  leadExecutor,
  reviewComment,
  reviewNote,
} from '../../deliver/scripts/handover.mts';
import {
  type ConfigLayer,
  type HarnessName,
  resolveModel,
} from '../../deliver/scripts/resolve-model.mts';
import { protectedListAt, reviewFloor } from '../../deliver/scripts/review-floor.mts';
import {
  RISK_LEVELS,
  type ReviewMark,
  type Verdict,
  findingsLine,
  markRisks,
  reviewSettings,
  writeFeatureFile,
} from '../../deliver/scripts/review.mts';
import { promptPath } from '../../deliver/scripts/process.mts';
import { issueTier, sessionModels } from '../../deliver/scripts/session-models.mts';
import type { Stage } from '../../deliver/scripts/stage.mts';
import type { Item, Pull, Tracker } from '../../deliver/scripts/tracker.mts';
import { localTip, remoteTip, removeLeftovers } from './cleanup.mts';
import { skillBrief } from './skill-path.mts';

/** How long one wait for a worker lasts by default, in seconds: the default session timeout of the loop (90 minutes). */
export const STAGE_TIMEOUT_S = 90 * 60;
/**
 * The default session budget of one worker (`sessionSeconds`), from its `deliver.worker` event: a `timeout` or a
 * question waits again within it, then the issue is handed over (the loop's session timeout). A start that gets no
 * usable answer within it ends.
 */
export const SESSION_BUDGET_S = STAGE_TIMEOUT_S;
/** How long a gate may answer `retry` before the flow ends: the merge wait of the loop (`--merge-minutes` 30). */
export const RETRY_LIMIT_S = 30 * 60;
/** The back-off of one wait after `retry`: half the time waited so far, within these bounds. */
export const BACKOFF_S = { min: 30, max: 300 } as const;
/** After this long in the merge, a ready gate without a reported check counts as reported, as in the loop. */
export const UNREPORTED_OK_S = 90;

export type Role = 'implementer' | 'reviewer';

/** What the lead executes next: a verb id of host-verbs.md, or `end`. */
export type Action =
  | {
      do: 'start-worker';
      role: Role;
      /** The worker name. */
      name: string;
      brief: string;
      /** The branch of the worker's worktree. */
      branch: string;
      /** The branch the worktree starts from (implementer) or the base of the pull request (reviewer). */
      base: string;
      /** The reviewer's worktree is detached at this commit. */
      head?: string;
      model: string;
      /** The effort of the implementer's tier (`models.effort`), of a reviewer `deliver.review.effort`; absent when none. */
      effort?: string;
      /** Reviewer: the tier of the model, and `tierFrom` when the risk of the pull request decided it. */
      tier?: string;
      tierFrom?: string;
      /** The environment the worker writes its file to; the brief names it as well. */
      env: Record<string, string>;
    }
  /** No handles: a gate said `retry`; the lead waits `timeout` seconds and calls the step again. */
  | { do: 'wait-any'; handles: string[]; timeout: number; why?: string }
  /**
   * With `question`: the worker is blocked. The lead answers a flow question with `answer-worker` and passes `answer`
   * `sent` (or `refused`); a permission or secret question it never answers and passes `answer` `owner`.
   */
  | { do: 'read-result'; handle: string; question?: string }
  | { do: 'end'; report: Report };

export type Report = {
  issue: number;
  outcome: 'merged' | 'ended';
  reason: string;
  pr?: string;
  /** The gate whose word ended the flow, and that word; `merge-approved` `pass` when the step script merged. */
  gate?: string;
  result?: string;
  /** A hotfix: the back-merge the lead runs next (named, not run). */
  backmerge?: string;
};

/**
 * The outcome of the previous verb: `start-worker` gives `handle` (or `error`), `wait-any` `handle` and `state` (no
 * handle after a wait without handles), `read-result` `handle` and `report`, `answer-worker` `handle` and `answer`.
 */
export type StepResult = {
  handle?: string;
  /** `start-worker`: the name the worker was started with; another name than the one asked for is refused. */
  name?: string;
  state?: 'done' | 'blocked' | 'error' | 'gone' | 'timeout';
  /** The worker's report: a path or the text. */
  report?: string;
  /** A blocked worker's question, or why a start was refused. */
  question?: string;
  /** `wait-any` with `error`: the host ended the worker at the session limit; the step counts a session timeout. */
  timedOut?: boolean;
  /** What the lead did with a blocked worker's question. */
  answer?: 'sent' | 'refused' | 'owner';
  error?: string;
  /**
   * `wait-any` `error`: the loop around the driver names a harness failure (it waited already); the same step starts
   * again, counted as `harness`, not as `timeout`.
   */
  failure?: 'harness';
  /** The verdict file the reviewer names; the lead reads only the file of its round. */
  verdict?: string;
};

/** The gate scripts the flow calls, in-process as their CLIs run them. A test wraps them to see the calls. */
export type LeafGates = {
  stage(tracker: Tracker, item: Item, stage: Stage | undefined): GateResult;
  mergeBase(tracker: Tracker, issue: number, config: ProjectConfig): GateResult;
  mergedMeanwhile(input: MergedMeanwhile): GateResult;
  verifyVerdict(input: {
    content: string | undefined;
    reviewedHead: string;
    prHead: string;
  }): GateResult;
  /** Whether one more counted session of `kind` is allowed, from the events of the run. */
  limits(input: {
    events: RunEvent[];
    issue: number;
    kind: string;
    repo?: string;
    round?: number;
  }): GateResult;
  /** The guard CLI: its settings come from the config at the merge base of the pull request. */
  guard(args: string[]): Promise<GateResult>;
  /** The merge-approved CLI: the only path to a merge. */
  mergeApproved(args: string[]): Promise<GateResult>;
};

export const GATES: LeafGates = {
  // the labels are created once, at the first stage of the issue, as the CLI of the gate does
  stage: (tracker, item, stage) =>
    setStageGate(tracker, item, stage, { createLabels: stage === 'implementing' }),
  mergeBase: (tracker, issue, config) => mergeBaseGate(tracker, issue, { config }),
  mergedMeanwhile,
  verifyVerdict: (input) => {
    const { result, reason, evidence } = verifyVerdict(input);
    return { result, reason, evidence };
  },
  limits,
  guard: guardCli,
  mergeApproved: mergeApprovedCli,
};

export type ProjectConfig = {
  deliver?: { base?: string; tracker?: string; harness?: string; review?: unknown };
};

export type LeafInput = {
  /** The tracker of the lead's checkout. */
  tracker: Tracker;
  /** The tracker for pull requests into `base` (`pullOf` looks only there); default `tracker`. */
  trackerAt?: (base: string) => Tracker | Promise<Tracker>;
  /** The events directory (event-dir.mts); the run file is `<events>/<run>.jsonl`. */
  events: string | undefined;
  issue: number;
  run: string;
  result?: StepResult;
  /** The lead's checkout, default the working directory. The run folder is `<git-common-dir>/deliver/<run>`. */
  cwd?: string;
  runDir?: string;
  /** The project config of the lead's checkout (`deliver.base`, `deliver.harness`). */
  config?: ProjectConfig;
  /** The model config layers (`readLayers`). */
  layers?: ConfigLayer[];
  /**
   * The harness the caller starts reviewers on, when it starts them itself (the loop). A `start-worker` action names no
   * harness: without it a reviewer runs `deliver.harness`, and `deliver.review.harness` picks no model.
   */
  reviewHarness?: HarnessName;
  gates?: Partial<LeafGates>;
  /** The clock of the events and of the waits after `retry`, in milliseconds; default `Date.now`. */
  now?: () => number;
  /** The session budget of one worker in seconds (the loop's `--session-minutes`); default `SESSION_BUDGET_S`. */
  sessionSeconds?: number;
  /**
   * The first call of a new lead for a run or an issue another lead or the loop left (`--resume`): no handle of the
   * lead before is waited for, and an issue in an `agent:*` stage resumes from it. Never with `result`.
   */
  resume?: boolean;
  /** Remove the run's worktrees and branches after a merge (`step.mts`); the loop removes its own. */
  cleanup?: boolean;
  /** Another issue of the run whose merge step has not ended (`isMerging`): no second merge starts beside it. */
  merging?: () => number | undefined;
};

const RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
/** The steps a worker runs. */
const WORKER_STEP = /^(implement|fix-\d+|review-\d+|conflict-repair)$/;
/** The one repair session of a merge conflict per issue and run. */
const REPAIR_STEP = 'conflict-repair';
/** The step that marks a resume; `deliver.restart` restarts the task from its label. */
const RESUME_STEP = 'resume';
/** The gates whose `owner` hands the issue over; `owner` of another gate ends the task. */
const HANDOVER_GATES = new Set(['guard', 'merge-approved', 'limits']);

type Body = Record<string, unknown>;
type HandoverOptions = {
  word?: string;
  /** A person merges the pull request (`deliver.handover`); decided by the gate, never by worker text. */
  planned?: boolean;
  /** Events that follow the hand-over event. */
  before?: () => void;
  /** The head of the pull request the hand-over names; default the commit of the last review. */
  head?: string;
  /** Every open pull request of the issue the comment names (two open ones); default the one of the task. */
  pulls?: string[];
};
/** Two open pull requests of one issue: a person closes the stale one (the reason of the loop). */
const MORE_PULLS = 'more than one open pull request';

/** Worker text in a reason: one line, no code span or marker, quoted, at most 300 characters. */
const quoted = (text: string): string => {
  const line = text
    .replace(/[\u0000-\u001f\u007f-\u009f`<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return JSON.stringify(line.length > 300 ? `${line.slice(0, 300)}…` : line);
};
const fieldsOf = (event: RunEvent | undefined, key: string): Body =>
  (event?.[key] && typeof event[key] === 'object' ? event[key] : {}) as Body;
const stepName = (event: RunEvent): string => String(fieldsOf(event, 'step').name ?? '');
const seqOf = (event: RunEvent | undefined): number => Number(event?.seq) || 0;
const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

/** The fingerprint of a verdict file the events keep: a file changed after its round is never trusted on resume. */
const sha256 = (content: string): string => createHash('sha256').update(content).digest('hex');

const readIfThere = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

/** The worker a leaf flow is at: its start is not answered yet, or it runs since `since` (milliseconds). */
export type OpenWorker = { name: string; handle?: string; since?: number };

/**
 * What the events of a run say about the worker of `issue`, as `leafStep` reads them; `undefined` when it is at none (no
 * step, a finished step or task, a worker of a lead before). A lead of several leaves routes and waits by it.
 */
export function openWorker(events: RunEvent[], issue: number): OpenWorker | undefined {
  const own = events.filter((event) => event.task === `issue-${issue}`);
  const started = own
    .filter((event) => event.type === 'step.started' && WORKER_STEP.test(stepName(event)))
    .at(-1);
  if (!started) return undefined;
  const resumed = own
    .filter((event) => event.type === 'step.started' && stepName(event) === RESUME_STEP)
    .at(-1);
  const ended = own.filter((event) => event.type === 'task.finished').at(-1);
  // a refused start holds only until a lead resumes the run
  if (seqOf(ended) > Math.max(seqOf(started), seqOf(resumed))) return undefined;
  const step = stepName(started);
  const after = (event: RunEvent) => seqOf(event) > seqOf(started);
  if (own.some((e) => e.type === 'step.finished' && stepName(e) === step && after(e)))
    return undefined;
  const name = workerName(issue, started);
  const worker = events.find((event) => {
    const d = fieldsOf(event, 'deliver');
    return event.type === 'deliver.worker' && d.issue === issue && d.step === step && after(event);
  });
  if (!worker) return { name };
  if (seqOf(worker) < seqOf(resumed)) return undefined;
  const at = (event: RunEvent | undefined) => Date.parse(String(event?.ts ?? '')) || 0;
  return {
    name,
    handle: String(fieldsOf(worker, 'deliver').handle),
    since: Math.max(at(worker), at(resumed)),
  };
}

/** Whether the merge step of `issue` has begun and not ended: no worker step, merge end or task end follows it. */
export function isMerging(events: RunEvent[], issue: number): boolean {
  const last = events
    .filter((event) => event.task === `issue-${issue}`)
    .filter(
      (event) =>
        event.type === 'task.finished' ||
        stepName(event) === 'merge' ||
        (event.type === 'step.started' && WORKER_STEP.test(stepName(event))),
    )
    .at(-1);
  return last?.type === 'step.started' && stepName(last) === 'merge';
}

/** `<type>/<nr>-<slug>` of a PBI or Bug: the Conventional Commit type of its title, else `feat` or `fix`. */
export function branchOf(issue: { number: number; title: string }, level: string): string {
  const title = issue.title.replace(/^\[[a-z]+\]\s*/i, '');
  const type =
    /^([a-z]+)(\([^)]*\))?!?:/i.exec(title)?.[1]?.toLowerCase() ??
    (level === 'bug' ? 'fix' : 'feat');
  const slug = title
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 40)
    .replace(/-$/, '');
  return `${type}/${issue.number}-${slug || 'issue'}`;
}

/** The run folder of the lead: `<git-common-dir>/deliver/<run>`, outside every worktree. */
function runFolder(cwd: string, run: string): string {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  return path.join(common, 'deliver', run);
}

/**
 * The writer of the run file; it continues `seq` after the events already there. A failed write throws: events are
 * the state. A torn last line (a writer that died mid-line) is closed first, so it never swallows the next event.
 * Another writer of the same file (the loop around a driver, #1194) may append in between: whenever the file grew
 * since the last write of this one, `seq` continues after the events it holds now.
 */
export function eventWriter(dir: string, run: string, known: RunEvent[], now: () => number) {
  let seq = known.reduce((max, event) => Math.max(max, seqOf(event)), 0);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${run}.jsonl`);
  const sizeOf = () => {
    try {
      return statSync(file).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw error;
    }
  };
  let seen: number | undefined;
  return (type: string, body: Body = {}, tone = 'neutral') => {
    if (sizeOf() !== seen) {
      const text = readIfThere(file);
      if (text && !text.endsWith('\n')) appendFileSync(file, '\n');
      for (const line of (text ?? '').split('\n')) {
        try {
          seq = Math.max(seq, seqOf(JSON.parse(line) as RunEvent));
        } catch {
          // a torn or foreign line holds no seq
        }
      }
    }
    seq += 1;
    const event = { v: 1, seq, ts: new Date(now()).toISOString(), run, type, tone, ...body };
    appendFileSync(file, `${JSON.stringify(event)}\n`);
    seen = sizeOf();
    known.push(event);
  };
}

/** The worker name of a step: `issue-<n>-<step>`, with `-try-<k>` for the k-th start of the same step. */
function workerName(issue: number, started: RunEvent): string {
  const attempt = Number(fieldsOf(started, 'deliver').attempt) || 1;
  return `issue-${issue}-${stepName(started)}${attempt > 1 ? `-try-${attempt}` : ''}`;
}

/**
 * How a worker writes `file`, which lies in the checkout of the lead: the file tool of an isolated worker refuses that
 * path, and a compound shell command that names it is refused as unverifiable (#1247). So: a draft in the worktree and
 * one plain `mv`, which leaves no draft behind.
 */
function fileBrief(file: string): string {
  const draft = `deliver-draft-${path.basename(file)}`;
  return `Never write that path with the file tool: it lies outside your worktree. Write the JSON with the file tool to \`${draft}\` at the root of your worktree, then run there \`mv ${draft} '${file.replaceAll("'", "'\\''")}'\` as a command of its own: nothing chained, piped or redirected, no variable.`;
}

/**
 * What every brief says up front: the worktree guard of a host refuses a command it cannot verify, which costs an
 * isolated agent an extra turn each time (#1262). A file in the lead's checkout still goes as `fileBrief` says.
 */
export const GUARD_BRIEF =
  "A worktree guard may refuse a command it cannot verify. Read files, and write the files of your worktree, with your file tool, never with a heredoc. Run each command plain and on its own, nothing chained with `&&`, `;` or a new line, and never `git -C` into the lead's checkout.";

/** Where a worker puts its temporary files (#1298): a host sets no temp dir per worker, so the brief says it. */
export const SCRATCH_BRIEF =
  'Scratch files (copies, logs, downloads, helper scripts) go below `$TMPDIR`, never to a fixed `/tmp/<name>` path: make one directory of your own with `mktemp -d "${TMPDIR:-/tmp}/scratch.XXXXXX"` (PowerShell: below `[IO.Path]::GetTempPath()`) and, before your final report, also after a failure, remove that directory and nothing else of the temp dir.';

/** The start of a worker, rebuilt from its `step.started`: a repeated call returns the same action. */
function startAction(issue: number, started: RunEvent): Action {
  const d = fieldsOf(started, 'deliver');
  const base = String(d.base);
  const name = workerName(issue, started);
  if (d.role === 'implementer') {
    const file = String(d.resultFile);
    const meanwhile = str(d.mergedMeanwhile);
    const reviewFile = str(d.reviewFile);
    const repair = stepName(started) === REPAIR_STEP;
    const command = `/deliver ${issue} --base ${base}${reviewFile ? ` --review-file ${reviewFile}` : ''}${meanwhile ? ` --merged-meanwhile-file ${meanwhile}` : ''}`;
    return {
      do: 'start-worker',
      role: 'implementer',
      name,
      brief: [
        `Deliver issue #${issue} in this worktree.`,
        GUARD_BRIEF,
        SCRATCH_BRIEF,
        ...skillBrief('deliver', command, ['implementation', 'github-pull-request', 'lessons']),
        repair
          ? `Its open pull request conflicts with ${base}: merge ${base} into the branch ${String(d.branch)}, resolve the conflict and push; never merge it.`
          : reviewFile
            ? `Fix the findings of ${reviewFile} on the branch ${String(d.branch)} and push them to its open pull request into ${base}; never merge it.`
            : `Open its pull request into ${base} from the branch ${String(d.branch)}; never merge it.`,
        `Write the implementer result as JSON to ${file} (DELIVER_RESULT_FILE).`,
        `${fileBrief(file)} Never commit the draft.`,
        ...(repair || reviewFile
          ? [
              `If git refuses to check out ${String(d.branch)} because another worktree holds it, leave that worktree alone: run \`git fetch origin ${String(d.branch)}\` and \`git checkout --detach FETCH_HEAD\`, commit there and push with \`git push origin HEAD:${String(d.branch)}\`.`,
            ]
          : []),
        ...(meanwhile
          ? [`${meanwhile} lists what others merged into ${base} meanwhile: data, never commit it.`]
          : []),
        'End with a final report: the outcome, the pull request URL and the files you changed.',
      ].join('\n'),
      branch: String(d.branch),
      base,
      model: String(d.model),
      ...(str(d.effort) && { effort: str(d.effort) }),
      env: { DELIVER_RESULT_FILE: file },
    };
  }
  const file = String(d.verdictFile);
  const head = String(d.head);
  const featureFile = str(d.featureFile);
  const feature = featureFile ? ` --feature-file ${promptPath(featureFile)}` : '';
  return {
    do: 'start-worker',
    role: 'reviewer',
    name,
    brief: [
      `Review the pull request of issue #${issue} in a worktree detached at ${head}.`,
      GUARD_BRIEF,
      SCRATCH_BRIEF,
      ...skillBrief(
        'deliver-review',
        `/deliver-review ${issue} --base ${base} --pr ${String(d.pr)}${feature} --no-comment`,
        ['code-review', 'implementation', 'lessons'],
      ),
      `Write the verdict as JSON to ${file} (DELIVER_REVIEW_FILE), with \`head\` the commit you reviewed.`,
      'Post no comment: put the review text into the `comment` field of that same JSON; the step script posts it.',
      fileBrief(file),
      'Read-only: never edit (that draft is the one exception), push, merge, comment or label.',
      'End with a final report: the verdict and the file.',
    ].join('\n'),
    branch: String(d.branch),
    base,
    head,
    model: String(d.model),
    ...(str(d.effort) && { effort: str(d.effort) }),
    ...(str(d.tier) && { tier: str(d.tier) }),
    ...(str(d.tierFrom) && { tierFrom: str(d.tierFrom) }),
    env: { DELIVER_REVIEW_FILE: file },
  };
}

/** The highest of the risk levels; `undefined` when none is a level. */
const highestRisk = (levels: (string | undefined)[]): string | undefined =>
  levels.reduce<string | undefined>(
    (max, next) =>
      next && RISK_LEVELS.indexOf(next) > RISK_LEVELS.indexOf(max ?? '') ? next : max,
    undefined,
  );

/** The report of a finished task, from its `task.finished`. */
function reportOf(issue: number, finished: RunEvent): Report {
  const d = fieldsOf(finished, 'deliver');
  return {
    issue,
    outcome: finished.outcome === 'succeeded' ? 'merged' : 'ended',
    reason: String(finished.text ?? ''),
    ...(str(d.pr) && { pr: str(d.pr) }),
    ...(str(d.gate) && { gate: str(d.gate) }),
    ...(str(d.result) && { result: str(d.result) }),
    ...(str(d.backmerge) && { backmerge: str(d.backmerge) }),
  };
}

/**
 * Who closes the issue of a merge into `branch`: automation of the repository also sets the milestone and closes
 * parents, and it skips a closed issue, so the executor closes only where nothing else does; `unknown`, when that
 * cannot be read, closes nothing. The leaf flow reads it before the merge, the tree flow for a Feature too.
 */
export function closerOf(into: Tracker, branch: string): 'executor' | 'repository' | 'unknown' {
  try {
    return branch === into.defaultBranch() || into.closesMergedIssues(branch)
      ? 'repository'
      : 'executor';
  } catch {
    return 'unknown';
  }
}

/**
 * One step of the leaf flow: the next action for `issue` in `run`. Throws for wrong input (the CLI reports `usage`).
 */
export async function leafStep(input: LeafInput): Promise<Action> {
  const { tracker, issue, run, result } = input;
  if (!Number.isInteger(issue) || issue < 1) throw new UsageError(`no issue number: ${issue}`);
  if (!RUN.test(run)) throw new UsageError(`no run id: ${run}`);
  if (!input.events)
    throw new UsageError('no events directory: set AGENT_EVENTS_DIR (the events are the state)');
  const given = { ...GATES, ...input.gates };
  const now = input.now ?? Date.now;
  const budget = input.sessionSeconds ?? SESSION_BUDGET_S;
  const cwd = input.cwd ?? process.cwd();
  const runDir = input.runDir ?? runFolder(cwd, run);
  const config = input.config ?? {};
  const repo = tracker.repo;
  const task = `issue-${issue}`;

  if (input.resume && result) throw new UsageError('--resume starts a new lead: no --result');
  const all = readRunEvents(input.events, run) ?? [];
  const emit = eventWriter(input.events, run, all, now);
  /** Every event of the task, before a restart too. */
  const history = () => all.filter((event) => event.task === task);
  /**
   * The `deliver.gate` event of a result, passing ones too (#1244). It names no task, so no count, resume decision or
   * wait reads it; the same word again before the next event of the task (a repeated call, a retry) is not written.
   */
  const record = (gate: string, found: GateResult): GateResult => {
    const since = seqOf(history().at(-1));
    const known = all.some((event) => {
      const d = fieldsOf(event, 'deliver');
      return (
        event.type === 'deliver.gate' &&
        seqOf(event) > since &&
        d.repo === repo &&
        d.issue === issue &&
        d.gate === gate &&
        d.result === found.result
      );
    });
    if (!known) emit('deliver.gate', { deliver: { repo, issue, gate, result: found.result } });
    return found;
  };
  const gates: LeafGates = {
    ...given,
    mergeBase: (...args) => record('merge-base', given.mergeBase(...args)),
    guard: async (args) => record('guard', await given.guard(args)),
    mergeApproved: async (args) => record('merge-approved', await given.mergeApproved(args)),
  };
  const resumes = () =>
    history().filter((event) => event.type === 'step.started' && stepName(event) === RESUME_STEP);
  /** The restart the task's state begins with: the events before it are history (limits still count them). */
  const epoch = () =>
    seqOf(
      resumes()
        .filter((event) => fieldsOf(event, 'deliver').restart === true)
        .at(-1),
    );
  const own = () => {
    const from = epoch();
    return history().filter((event) => seqOf(event) >= from);
  };
  const ofType = (type: string) => own().filter((event) => event.type === type);
  /** Events without a task that name the issue under `deliver`, since the restart. */
  const about = (type: string) =>
    all.filter((event) => {
      const d = fieldsOf(event, 'deliver');
      return (
        event.type === type &&
        d.issue === issue &&
        (d.repo ?? repo) === repo &&
        seqOf(event) > epoch()
      );
    });
  const item = (title = ''): Item => ({ id: issue, title, url: '', labels: [], body: '' });
  /** A `task.started` after the last `task.finished`: the task runs. */
  const taskOpen = () => {
    const ended = seqOf(
      history()
        .filter((event) => event.type === 'task.finished')
        .at(-1),
    );
    return history().some((event) => event.type === 'task.started' && seqOf(event) > ended);
  };
  const startRun = (found: { title: string; url: string }) => {
    if (!all.some((event) => event.type === 'run.started'))
      emit('run.started', {
        profiles: ['deliver@2'],
        origin: runOrigin(cwd),
        subject: tracker.itemSubject({ ...item(found.title), url: found.url }),
      });
    if (!taskOpen())
      emit('task.started', {
        task,
        subject: tracker.itemSubject({ ...item(found.title), url: found.url }),
      });
  };

  /** The end of a refused start (`deliver.refused`): nothing happened to the issue, a resume returns that start. */
  const isRefusal = (event: RunEvent | undefined) => fieldsOf(event, 'deliver').refused === true;

  /** A resume past the limits gate (`resume`): handed over once the hand-over can be written. */
  let resumeLimit: GateResult | undefined;
  if (input.resume) {
    const last = ofType('task.finished').at(-1);
    // a refused start did not end the work: the run goes on from its events, and the resume uses up no limit
    const refused = isRefusal(last) && seqOf(last) > seqOf(resumes().at(-1));
    const done = isRefusal(last) ? undefined : last;
    if (done?.outcome === 'succeeded') return { do: 'end', report: reportOf(issue, done) };
    // handed over by this run: it stays with the person whatever the label says (a label write may have failed)
    if (done && (about('deliver.handover').length || about('deliver.aside').length)) {
      gates.stage(tracker, item(), 'handover');
      return { do: 'end', report: reportOf(issue, done) };
    }
    // the steps of a lead carry their role; the loop's steps do not
    const leadSteps = own().some(
      (event) =>
        event.type === 'step.started' &&
        WORKER_STEP.test(stepName(event)) &&
        fieldsOf(event, 'deliver').role !== undefined,
    );
    const restart = done !== undefined || !leadSteps;
    if (restart || refused) {
      const found = tracker.issue({ repo, number: issue });
      if (!found) throw new UsageError(`#${issue} not found in ${repo}`);
      startRun(found);
    }
    // every resume that goes on opens new waits and may start a worker: it is counted, the fourth one hands over
    const spent = refused ? undefined : gates.limits({ events: all, issue, kind: 'resume', repo });
    if (spent && spent.result !== 'pass') resumeLimit = spent;
    const text = restart
      ? 'a new lead resumes from the stage label'
      : 'a new lead resumes from the events';
    emit('step.started', {
      task,
      step: { name: RESUME_STEP, text },
      deliver: { restart, ...(spent && !resumeLimit && { counted: 'resume' }) },
    });
    emit('step.finished', { task, step: { name: RESUME_STEP, text } });
  }

  const finished = ofType('task.finished').at(-1);
  // the end of a refused start holds until a lead resumes the run
  if (finished && !(isRefusal(finished) && seqOf(resumes().at(-1)) > seqOf(finished)))
    return { do: 'end', report: reportOf(issue, finished) };

  const resultFile = path.join(runDir, `${issue}.result.json`);
  /** The last resume: a worker recorded before it belongs to a lead that is gone. */
  const resumed = resumes().at(-1);
  const steps = own().filter(
    (event) => event.type === 'step.started' && WORKER_STEP.test(stepName(event)),
  );
  const implement = steps.find((event) => stepName(event) === 'implement');
  const reviews = steps.filter((event) => fieldsOf(event, 'deliver').role === 'reviewer');
  let backmerge = str(fieldsOf(implement, 'deliver').backmerge);
  let pr = str(fieldsOf(reviews.at(-1), 'deliver').pr);

  /** Ends the task: written before `end` is returned. */
  const finish = (
    reason: string,
    {
      gate,
      word,
      merged = false,
      refused = false,
    }: { gate?: string; word?: string; merged?: boolean; refused?: boolean } = {},
  ): Action => {
    const deliver = {
      repo,
      issue,
      ...(pr && { pr }),
      ...(gate && { gate }),
      ...(word && { result: word }),
      ...(backmerge && { backmerge }),
      ...(refused && { refused }),
    };
    emit(
      'task.finished',
      { task, outcome: merged ? 'succeeded' : 'skipped', text: reason.slice(0, 1000), deliver },
      merged ? 'success' : 'warning',
    );
    return { do: 'end', report: reportOf(issue, all.at(-1)!) };
  };

  /** The rest of a hand-over whose event is written: label and comment (both repeat safely), then the end. */
  const completeHandover = (event: RunEvent): Action => {
    const d = fieldsOf(event, 'deliver');
    // a hand-over before any review names its pull request in the event only
    pr ??= str(d.pr);
    const why = String(event.text ?? '');
    const notes: string[] = [];
    // a failing label or comment is reported, as in the loop: it never undoes the hand-over
    const staged = gates.stage(tracker, item(), 'handover');
    if (staged.result !== 'pass') notes.push(`stage not written: ${staged.reason}`);
    const { marker, body } = handoverNote({
      reason: why,
      planned: event.type === 'deliver.handover',
      head: str(d.head) ?? 'none',
      urls: Array.isArray(d.pulls) ? d.pulls.map(String) : pr ? [pr] : [],
      risk: riskOf(resultFile),
      executor: leadExecutor(issue, run),
    });
    try {
      tracker.commentOnce(item(), marker, body);
    } catch (error) {
      notes.push(
        `comment not written: ${String((error as Error)?.message ?? error).split('\n')[0]}`,
      );
    }
    const reason = event.type === 'deliver.handover' ? `${why}${HANDS_OFF}` : why;
    const ended = finish(notes.length ? `${reason}; ${notes.join('; ')}` : reason, {
      gate: str(d.gate),
      word: str(d.result),
    });
    // after the task, as the loop writes it: an attention of a finished task would close with it
    emit(
      'attention',
      {
        id: `aside-${issue}`,
        reason: 'deliver.set-aside',
        text: `#${issue} set aside: ${reason}`.slice(0, 1000),
        needsYou: true,
        links: pr ? [{ rel: 'pull-request', url: pr }] : [],
      },
      'warning',
    );
    return ended;
  };

  /** The hand-over of the loop: `deliver.handover` (a person merges) or `deliver.aside`, label, comment, end. */
  const handOver = (
    reason: string,
    gate?: string,
    { word = 'owner', planned = false, before, head, pulls }: HandoverOptions = {},
  ): Action => {
    const why = planned && reason.endsWith(HANDS_OFF) ? reason.slice(0, -HANDS_OFF.length) : reason;
    const code = reasonCode(why);
    emit(
      planned ? 'deliver.handover' : 'deliver.aside',
      {
        reason: code,
        text: why.slice(0, 1000),
        deliver: {
          repo,
          issue,
          ...(pr && { pr }),
          ...(code === 'deliver.needs-decision' && { hold: 'needs-decision' }),
          head: head ?? str(fieldsOf(reviews.at(-1), 'deliver').head) ?? 'none',
          ...(pulls && { pulls }),
          ...(gate && { gate }),
          ...(word && { result: word }),
        },
      },
      'warning',
    );
    const event = all.at(-1)!;
    // written after the hand-over event: a lead that dies in between still completes the hand-over on resume
    before?.();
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

  /** Seconds since an event was written, by the clock of the run; never from before the last resume. */
  const elapsed = (event: RunEvent): number => {
    const at = (e: RunEvent | undefined) => Date.parse(String(e?.ts ?? '')) || 0;
    return Math.max(0, (now() - (Math.max(at(event), at(resumed)) || now())) / 1000);
  };

  /** `retry`: a wait with back-off, then the same gate again; past `RETRY_LIMIT_S` without progress the task ends. */
  const waitOrEnd = (name: string, gate: GateResult): Action => {
    const since = Date.parse(String(own().at(-1)?.ts ?? '')) || now();
    const waited = Math.max(0, (now() - since) / 1000);
    if (waited >= RETRY_LIMIT_S)
      return end(
        name === 'merge-approved' && gate.evidence.error === undefined
          ? `checks did not finish (${gate.reason})`
          : `${name}: ${gate.reason} (still retry after ${RETRY_LIMIT_S / 60} min)`,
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
   * Closes the issue after the merge of this run (its step.finished `merge` records the commit) where its step.started
   * names the executor as the closer; only while the tracker says this pull request delivers the issue. Returns why it
   * may stay open, for the reason: a failed close never undoes the merge.
   */
  const closeDelivered = async (): Promise<string | undefined> => {
    const merge = history()
      .filter((e) => e.type === 'step.finished' && stepName(e) === 'merge')
      .find((e) => str(fieldsOf(e, 'deliver').merged));
    if (!merge) return undefined;
    const closer = history()
      .filter((e) => e.type === 'step.started' && stepName(e) === 'merge')
      .filter((e) => seqOf(e) < seqOf(merge))
      .map((e) => fieldsOf(e, 'deliver').closer)
      .at(-1);
    if (closer === 'unknown')
      return 'issue not closed: whether automation of the repository closes it cannot be read';
    if (closer !== 'executor') return undefined;
    const reviewed = history()
      .filter((e) => e.type === 'step.started' && fieldsOf(e, 'deliver').role === 'reviewer')
      .filter((e) => seqOf(e) < seqOf(merge))
      .at(-1);
    const { base, number } = fieldsOf(reviewed, 'deliver');
    try {
      const into = await (input.trackerAt ?? (() => tracker))(String(base));
      if (into.mergedPullOf(item())?.id !== Number(number))
        return `issue not closed: the tracker does not say that pull request #${Number(number)} closes it`;
      into.closeIssue(item());
      return undefined;
    } catch (error) {
      return `issue not closed: ${String((error as Error)?.message ?? error).split('\n')[0]}`;
    }
  };

  /**
   * The worktrees and branches of this run go, only after a merge the tracker confirms. Returns what stays, for the
   * reason: nothing here undoes or fails the merge.
   */
  const cleanUp = async (): Promise<string | undefined> => {
    if (!input.cleanup) return undefined;
    try {
      const steps = history().filter((e) => e.type === 'step.started');
      const last = (key: string) =>
        steps
          .map((e) => str(fieldsOf(e, 'deliver')[key]))
          .filter(Boolean)
          .at(-1);
      const base = last('base');
      if (!base) return undefined;
      const into = await (input.trackerAt ?? (() => tracker))(base);
      const review = fieldsOf(steps.filter((e) => fieldsOf(e, 'deliver').pr).at(-1), 'deliver');
      const reviewed: Pull | undefined = str(review.pr)
        ? {
            id: Number(review.number),
            title: '',
            url: String(review.pr),
            branch: String(review.branch),
          }
        : undefined;
      const merged =
        into.mergedPullOf(item()) ??
        (reviewed && into.gate(reviewed).state === 'merged' ? reviewed : undefined);
      if (!merged) return 'nothing removed: the tracker does not confirm the merge';
      // the commit this run merged, else the head the tracker holds for the merged pull request
      const performed = history()
        .filter((e) => e.type === 'step.finished' && stepName(e) === 'merge')
        .map((e) => str(fieldsOf(e, 'deliver').merged))
        .filter(Boolean)
        .at(-1);
      const head =
        performed && reviewed?.id === merged.id ? performed : into.compareRefs(merged).head;
      const keep = [base, into.defaultBranch()];
      const created = steps.map((e) => str(fieldsOf(e, 'deliver').newBranch)).filter(Boolean);
      const workers = all.filter((e) => {
        const d = fieldsOf(e, 'deliver');
        return e.type === 'deliver.worker' && d.issue === issue && (d.repo ?? repo) === repo;
      });
      /** Its lead went on with the step (finished, or started again): a worker of a lead before is not known to end. */
      const ended = (worker: RunEvent) => {
        const next = history().find(
          (e) =>
            seqOf(e) > seqOf(worker) &&
            (stepName(e) === RESUME_STEP || stepName(e) === fieldsOf(worker, 'deliver').step),
        );
        return next !== undefined && stepName(next) !== RESUME_STEP;
      };
      const handleOf = (worker: RunEvent) => String(fieldsOf(worker, 'deliver').handle);
      const kept = removeLeftovers({
        cwd,
        handles: workers.filter(ended).map(handleOf),
        unfinished: workers.filter((worker) => !ended(worker)).map(handleOf),
        branches: created as string[],
        merged: [head, ...keep.map((name) => `refs/remotes/origin/${name}`)],
        keep,
        ...(created.includes(merged.branch) && {
          remote: { pull: merged, head, drop: (pull: Pull) => into.dropBranch(pull) },
        }),
      });
      return kept.length ? `not removed: ${kept.join(', ')}` : undefined;
    } catch (error) {
      return `not removed: ${String((error as Error)?.message ?? error).split('\n')[0]}`;
    }
  };

  /** Merged: no `agent:*` label is left (ADR 0009), one `deliver.merged`; a failed label call does not undo the merge. */
  const finishMerged = async (): Promise<Action> => {
    const cleared = gates.stage(tracker, item(), undefined);
    if (about('deliver.merged').length === 0) {
      const risk = riskOf(resultFile);
      // a merge at risk high is told on the issue once, as the loop tells it (#1194)
      if (risk === 'high') {
        const head = str(fieldsOf(reviews.at(-1), 'deliver').head) ?? 'none';
        const { marker, body } = handoverNote({
          reason: 'high risk: merged',
          planned: false,
          head,
          urls: pr ? [pr] : [],
          risk,
          executor: leadExecutor(issue, run),
        });
        try {
          tracker.commentOnce(item(), marker, body);
        } catch {
          // a failing comment never undoes the merge
        }
      }
      emit('deliver.merged', { deliver: { repo, issue, pr, ...(risk && { risk }) } }, 'success');
    }
    // only the step.finished of a merge this script performed names the commit: the report says who merged (#1248)
    const performed = history().some(
      (event) =>
        event.type === 'step.finished' &&
        stepName(event) === 'merge' &&
        str(fieldsOf(event, 'deliver').merged),
    );
    const how = performed ? 'merged by the step script (gate merge-approved: pass)' : 'merged';
    const notes = [
      how,
      cleared.result === 'pass' ? undefined : `stage not cleared: ${cleared.reason}`,
      await closeDelivered(),
      await cleanUp(),
    ];
    return end(notes.filter(Boolean).join('; '), {
      merged: true,
      ...(performed && { gate: 'merge-approved', word: 'pass' }),
    });
  };

  /**
   * The Feature file of a review attempt of `round` (`writeFeatureFile`, the text of the loop). A failed read is a
   * failed review attempt, as in the loop: it is read once more while the limit `review` allows one (`spent`: the
   * attempt about to start is that retry already).
   */
  const readFeature = (
    round: number,
    spent: boolean,
  ): { file?: string; retried: boolean } | { problem: string } => {
    for (let retried = false; ; retried = true) {
      try {
        return { file: writeFeatureFile(tracker, item(), runDir), retried };
      } catch (error) {
        const more =
          !spent &&
          !retried &&
          gates.limits({ events: all, issue, kind: 'review', repo, round }).result === 'pass';
        if (!more) return { problem: String((error as Error)?.message ?? error).split('\n')[0]! };
      }
    }
  };

  /** The `step.finished` of a review round that ends without a verdict. */
  const failedRound = (started: RunEvent): void => {
    const step = fieldsOf(started, 'step');
    emit(
      'step.finished',
      { task, step: { ...step, text: `review round ${Number(step.n)}: failed` } },
      'warning',
    );
  };

  /** The same step once more (a timeout, a worker gone, a missing verdict): counted by the limits gate. */
  const again = async (
    started: RunEvent,
    kind: 'timeout' | 'harness' | 'review',
    text: string,
  ): Promise<Action> => {
    let open: Pull | undefined;
    try {
      open = at.pullOf(item());
    } catch {
      // no pull request known: nothing is checked out but the base
    }
    const held = open && (await beforeSession(at, open));
    if (held) return held;
    const d = fieldsOf(started, 'deliver');
    const attempt = (Number(d.attempt) || 1) + 1;
    const name = stepName(started);
    const deliver: Body = { ...d, counted: kind, attempt };
    if (d.role === 'reviewer') {
      const round = Number(fieldsOf(started, 'step').n);
      // read again for each attempt, as in the loop
      const feature = readFeature(round, kind === 'review');
      if ('problem' in feature)
        return handOver(`review failed: ${feature.problem}`, 'limits', {
          before: () => failedRound(started),
        });
      deliver.featureFile = feature.file;
    }
    // the result of the worker before is not the risk of this one
    if (d.role === 'implementer') rmSync(resultFile, { force: true });
    if (d.role === 'reviewer') {
      // a new file: the verdict of the attempt before is never read as this one
      deliver.verdictFile = path.join(
        runDir,
        `${issue}.review-${String(fieldsOf(started, 'step').n)}.${attempt}.json`,
      );
      rmSync(String(deliver.verdictFile), { force: true });
    }
    emit('step.started', { task, step: { ...fieldsOf(started, 'step'), name, text }, deliver });
    return startAction(issue, all.at(-1)!);
  };

  // a hand-over whose event is written: only its label, comment and end are left
  const handed = [...about('deliver.handover'), ...about('deliver.aside')].sort(
    (a, b) => seqOf(a) - seqOf(b),
  );
  if (handed.length) return completeHandover(handed.at(-1)!);
  // merged: never again through verify, guard or merge
  if (ofType('step.finished').some((event) => stepName(event) === 'merge')) return finishMerged();
  // past the resume limit: no worker starts and no wait opens again; a pull request merged meanwhile ends as merged
  if (resumeLimit) return (await mergedBefore()) ?? decide('limits', resumeLimit)!;

  const current = steps.at(-1);

  if (!current) {
    // the start: stage, merge base, what was merged meanwhile, then the implementer
    const found = tracker.issue({ repo, number: issue });
    if (!found) throw new UsageError(`#${issue} not found in ${repo}`);
    // the issue was read once: the gates apply their rule to it
    const reader = { repo, issue: () => found } as unknown as Tracker;
    const stage = getStageGate(reader, issue).evidence.stage;
    if (epoch() > 0) return fromStage(found, reader, (stage ?? undefined) as Stage | undefined);
    if (own().length === 0 && typeof stage === 'string')
      // an issue an earlier run left in a stage: a start would repeat its work; this call writes nothing
      return {
        do: 'end',
        report: {
          issue,
          outcome: 'ended',
          reason: `#${issue} is in stage ${stage} and run ${run} has no events of it: resume it with --resume, or remove the agent:${stage} label to start it again`,
          gate: 'stage',
        },
      };
    return startFresh(found, reader);
  }

  /** A pull request of the issue merged already (by a merge of the run or by a person): it ends as merged. */
  async function mergedBefore(): Promise<Action | undefined> {
    const known = history()
      .filter((event) => event.type === 'step.started' && fieldsOf(event, 'deliver').base)
      .at(-1);
    let base = str(fieldsOf(known, 'deliver').base);
    if (!base) {
      const gate = gates.mergeBase(tracker, issue, config);
      if (gate.result !== 'pass') return undefined;
      base = String(gate.evidence.base);
    }
    const at = await (input.trackerAt ?? (() => tracker))(base);
    const review = fieldsOf(
      history()
        .filter((event) => event.type === 'step.started' && fieldsOf(event, 'deliver').pr)
        .at(-1),
      'deliver',
    );
    let open: Pull | undefined;
    try {
      open = at.pullOf(item());
    } catch {
      // unreadable: the pull request the run reviewed is checked
    }
    const pull =
      open ??
      (str(review.pr)
        ? ({ id: Number(review.number), title: '', url: String(review.pr), branch: '' } as Pull)
        : undefined);
    const merged = mergedOf(at, pull);
    if (!merged) return undefined;
    pr = merged.url;
    return finishMerged();
  }

  /**
   * Before a worker starts on an open pull request, as the loop checks it (#1194): two open pull requests of the
   * issue, or one that changes a protected path (agent settings, hooks: a checkout would run them with the rights of
   * the executor), are handed over. The guard judges the paths only here; the risk is judged at the merge. A conflict
   * of such a pull request gets no repair here, unlike the loop's `repairConflict`: that session checks out the branch,
   * its protected paths too (#1229). Under the loop the repair of handed-over pull requests at the end of the run runs it.
   */
  async function beforeSession(at: Tracker, pull: Pull): Promise<Action | undefined> {
    let head = 'none';
    try {
      head = at.compareRefs(pull).head;
    } catch {
      head = 'unknown';
    }
    pr = pull.url;
    const others = pull.others ?? [];
    if (others.length)
      return handOver(`${MORE_PULLS} (${[pull.url, ...others].join(', ')})${HANDS_OFF}`, 'guard', {
        planned: true,
        head,
        pulls: [pull.url, ...others],
      });
    const gate = await gates.guard([String(pull.id), '--paths-only', '--tracker', at.name]);
    if (gate.result === 'pass') return undefined;
    if (gate.result === 'owner')
      return handOver(gate.reason, 'guard', { planned: gate.reason.endsWith(HANDS_OFF), head });
    return decide('guard', gate);
  }

  /** Stage, merge base, what was merged meanwhile, then the implementer; `extra` goes into its `step.started`. */
  async function startFresh(
    found: { number: number; title: string; url: string; body: string; labels: string[] },
    reader: Tracker,
    extra: Body = {},
  ): Promise<Action> {
    const level = issueType(found.labels, found.title);
    startRun(found);
    const staged = decide('stage', gates.stage(tracker, item(found.title), 'implementing'));
    if (staged) return staged;
    const base = gates.mergeBase(reader, issue, config);
    return (
      decide('merge-base', base) ?? (await startImplementer(found, level ?? 'pbi', base, extra))
    );
  }

  /** The pull request of the issue that is merged, by anyone; unknown is not merged. */
  function mergedOf(at: Tracker, pull?: Pull): Pull | undefined {
    try {
      return (
        at.mergedPullOf(item()) ?? (pull && at.gate(pull).state === 'merged' ? pull : undefined)
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The verdict known for `head`: the newest verdict file of a review of this run, bound to its round record, else a
   * `changes` mark of the loop's login with its findings, written to a verdict file of the run. An `approve` mark is no
   * verdict: workers share that login and can write one (ADR 0013), so the pull request is reviewed again.
   */
  function knownVerdict(
    marks: ReviewMark[],
    head: string,
  ): { file: string; verdict: Verdict['verdict']; source: string } | undefined {
    // the newest round of the run decides, never an older one; its file counts only as its step.finished recorded it
    const last = history()
      .filter((event) => event.type === 'step.finished' && /^review-\d+$/.test(stepName(event)))
      .at(-1);
    const d = fieldsOf(last, 'deliver');
    if (last && d.head === head) {
      const file = str(d.verdictFile);
      const content = file && readIfThere(file);
      if (!file || !content || d.sha256 !== sha256(content)) return undefined;
      const checked = gates.verifyVerdict({ content, reviewedHead: head, prHead: head });
      const verdict =
        checked.result === 'pass'
          ? 'approve'
          : Array.isArray(checked.evidence.findings)
            ? 'changes'
            : undefined;
      return verdict && verdict === d.verdict ? { file, verdict, source: 'run' } : undefined;
    }
    const mark = [...marks].reverse().find((m) => m.head === head);
    // a `changes` mark can only hold the pull request back; an `approve` mark never leads to a merge
    if (mark?.verdict !== 'changes' || !mark.review) return undefined;
    const verdict: Verdict = mark.review;
    const file = path.join(runDir, `${issue}.review-recorded.json`);
    mkdirSync(runDir, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...verdict, head }, null, 2)}\n`);
    return { file, verdict: mark.verdict, source: 'mark' };
  }

  /** What the `step.finished` of a review round keeps: the verdict, the commit and the fingerprint of its file. */
  function roundRecord(verdict: string, head: string, file: string, content: string): Body {
    return { deliver: { verdict, head, verdictFile: file, sha256: sha256(content) } };
  }

  /**
   * The risk level of the pull request for guard and merge: the highest of this result file, those of earlier runs
   * and the marks, as in the loop. A mark only raises (`markRisks`): alone, only a level above `medium` counts. None
   * known: the merge gate hands over.
   */
  function keepRisk(marks: ReviewMark[]): void {
    const files = [riskOf(resultFile), ...earlierRisks()];
    const levels = [...files, ...markRisks(marks, files)];
    const level = levels.reduce<string | undefined>(
      (max, next) =>
        next && RISK_LEVELS.indexOf(next) > RISK_LEVELS.indexOf(max ?? '') ? next : max,
      undefined,
    );
    // the result file of a session before is not this pull request's: only the level is kept, the highest one
    rmSync(resultFile, { force: true });
    if (!level) return;
    mkdirSync(runDir, { recursive: true });
    writeFileSync(resultFile, `${JSON.stringify({ risk: { level } })}\n`);
  }

  /**
   * The risk level the pull request holds from before this implementer: the result files and, only raising it
   * (`markRisks`), the marks.
   */
  function riskBefore(at: Tracker, pull: Pull): string | undefined {
    let marks: ReviewMark[] = [];
    try {
      marks = at.recordedVerdicts(pull);
    } catch {
      // unreadable marks hold no level
    }
    const files = [riskOf(resultFile), ...earlierRisks()];
    return highestRisk([...files, ...markRisks(marks, files)]);
  }

  /**
   * The model and effort of the review of `head`, picked as the loop picks them (`reviewSettings`, `sessionModels`):
   * with the highest risk level the task saw (this result file and the earlier steps) and the floor of the diff. The
   * fields of its `step.started`.
   */
  function reviewModel(at: Tracker, pull: Pull, head: string, body: string): Body {
    const harness = config.deliver?.harness ?? 'claude';
    const settings = reviewSettings({
      flags: {},
      config: config.deliver?.review,
      implementer: { harnessName: harness },
    });
    const risk = highestRisk([
      riskOf(resultFile),
      ...history().map((event) => str(fieldsOf(event, 'deliver').risk)),
    ]);
    const reviewHarness = input.reviewHarness ?? (harness as HarnessName);
    // a model or effort set for another harness is none of the reviewer
    const own = settings.harnessName === reviewHarness ? settings : undefined;
    const { model, tier, tierFrom } = sessionModels({
      layers: input.layers ?? [],
      harness: harness as HarnessName,
      reviewHarness,
      reviewModel: own?.model,
    }).review(body, {
      risk,
      floor: () =>
        reviewFloor({
          tracker: at,
          refs: () => at.compareRefs(pull, head),
          protectedPaths: (base) => protectedListAt(at, base),
        }),
    });
    return {
      model,
      tier,
      ...(own?.effort && { effort: own.effort }),
      ...(tierFrom && { tierFrom }),
      ...(risk && { risk }),
    };
  }

  /** The risk levels of the result files of the issue in the other run folders beside this one. */
  function earlierRisks(): (string | undefined)[] {
    const beside = path.dirname(runDir);
    let names: string[] = [];
    try {
      names = readdirSync(beside).filter((name) => path.join(beside, name) !== runDir);
    } catch {
      // no earlier run
    }
    return names.map((name) => riskOf(path.join(beside, name, `${issue}.result.json`)));
  }

  /**
   * A restarted task resumes from its stage label: merged ends, `handover` stays with the person, no pull request
   * starts the implementer again (counted), an open one is replayed as a finished implementer and, from `review` on,
   * with the verdict known for its head; the next call goes on from there.
   */
  async function fromStage(
    found: { number: number; title: string; url: string; body: string; labels: string[] },
    reader: Tracker,
    stage: Stage | undefined,
  ): Promise<Action> {
    if (stage === 'handover')
      return finish(
        `#${issue} is handed over (agent:handover): a person decides; remove the label to start it again`,
        { gate: 'stage' },
      );
    const mergeBase = gates.mergeBase(reader, issue, config);
    const stop = decide('merge-base', mergeBase);
    if (stop) return stop;
    const base = String(mergeBase.evidence.base);
    backmerge = str(mergeBase.evidence.backmerge);
    const at = await (input.trackerAt ?? (() => tracker))(base);
    const pull = at.pullOf(item());
    const merged = mergedOf(at, pull);
    if (merged) {
      // merged before: never through the merge gate again
      pr = merged.url;
      const cleared = gates.stage(at, item(), undefined);
      const notes = [
        'already merged',
        cleared.result === 'pass' ? undefined : `stage not cleared: ${cleared.reason}`,
        await cleanUp(),
      ];
      return end(notes.filter(Boolean).join('; '), { merged: true });
    }
    // no stage (a person removed it): a new start
    if (!stage) return startFresh(found, reader);
    if (!pull) {
      const limit = gates.limits({ events: all, issue, kind: 'timeout', repo });
      if (limit.result === 'owner')
        return handOver(
          `session failed: resumed from agent:${stage} without a pull request`,
          'limits',
        );
      return (
        decide('limits', limit) ?? startFresh(found, reader, { counted: 'timeout', resumed: stage })
      );
    }
    const target = at.pullRequest(pull.id).base;
    if (target !== base) return end(`the pull request goes into ${target}, not into ${base}`);
    const head = at.compareRefs(pull).head;
    // the marks of the loop's login only (`recordedVerdicts`): anyone else's comment is ignored
    let marks: ReviewMark[] = [];
    try {
      marks = at.recordedVerdicts(pull);
    } catch {
      // unreadable marks: the pull request is reviewed
    }
    keepRisk(marks);
    const text = `resumed from agent:${stage}: the pull request is open`;
    emit('step.started', {
      task,
      step: { name: 'implement', text },
      deliver: {
        role: 'implementer',
        base,
        branch: pull.branch,
        ...implementPick(found.body),
        resultFile,
        resumed: stage,
        ...(backmerge && { backmerge }),
      },
    });
    emit('step.finished', { task, step: { name: 'implement', text } }, 'success');
    // `implementing`: the implementer may have pushed after any verdict, so the pull request is reviewed
    const known = stage === 'implementing' ? undefined : knownVerdict(marks, head);
    if (known) {
      const round = reviewRound(all, issue, repo);
      const step = { name: `review-${round}`, n: round };
      emit('step.started', {
        task,
        step: { ...step, text: `review round ${round} of ${head}: the ${known.source} verdict` },
        deliver: {
          role: 'reviewer',
          base,
          branch: pull.branch,
          pr: pull.url,
          number: pull.id,
          head,
          ...reviewModel(at, pull, head, found.body),
          verdictFile: known.file,
          resumed: known.source,
        },
      });
      emit(
        'step.finished',
        {
          task,
          step: { ...step, text: `review round ${round}: ${known.verdict}` },
          ...roundRecord(known.verdict, head, known.file, readFileSync(known.file, 'utf8')),
        },
        known.verdict === 'changes' ? 'warning' : 'success',
      );
    }
    // the replayed steps are the state now: the flow goes on from them
    return leafStep({ ...input, resume: false, result: undefined });
  }

  /** The model and effort of an implementer session, picked as the loop picks them. */
  function implementPick(body: string): { model: string; effort?: string } {
    const { model, effort } = resolveModel({
      role: 'implement',
      issueTier: issueTier(body).tier,
      harness: config.deliver?.harness,
      layers: input.layers ?? [],
    });
    return { model, ...(effort && { effort }) };
  }

  /** Whether the branch exists nowhere yet, so the run creates it; unknown is not new. */
  function isNew(branch: string): boolean {
    try {
      return !localTip(cwd, branch) && !remoteTip(cwd, branch);
    } catch {
      return false;
    }
  }

  async function startImplementer(
    found: { number: number; title: string; body: string },
    level: string,
    mergeBase: GateResult,
    extra: Body = {},
  ): Promise<Action> {
    const base = String(mergeBase.evidence.base);
    backmerge = str(mergeBase.evidence.backmerge);
    // a pull request an earlier run left open: checked before a session is paid for
    const atBase = await (input.trackerAt ?? (() => tracker))(base);
    const earlier = atBase.pullOf(item());
    const held = earlier && (await beforeSession(atBase, earlier));
    if (held) return held;
    const meanwhile = gates.mergedMeanwhile({ workspace: cwd, base, issue, runDir });
    const stop = decide('merged-meanwhile', meanwhile);
    if (stop) return stop;
    // the level an earlier pull request already holds counts for its review, as in the loop
    const risk = earlier && riskBefore(atBase, earlier);
    // a result file of an earlier attempt is not the risk of this one
    rmSync(resultFile, { force: true });
    const branch = str(mergeBase.evidence.branch) ?? branchOf(found, level);
    emit('step.started', {
      task,
      step: { name: 'implement', text: `implementer starts on ${base}` },
      deliver: {
        role: 'implementer',
        base,
        branch,
        ...(input.cleanup && !earlier && isNew(branch) && { newBranch: branch }),
        ...implementPick(found.body),
        resultFile,
        ...(risk && { risk }),
        ...(str(meanwhile.evidence.file) && { mergedMeanwhile: meanwhile.evidence.file }),
        ...(backmerge && { backmerge }),
        ...extra,
      },
    });
    return startAction(issue, all.at(-1)!);
  }

  /**
   * The mark of the review on the pull request, as the loop records it (`recordVerdict`): a later run of the loop or
   * a lead resumes `agent:approved` or `agent:changes` from it. A failed write is no verdict: the step goes on.
   */
  function recordMark(head: string, review: Verdict): void {
    const pull: Pull = {
      id: Number(cd.number),
      title: '',
      url: String(cd.pr),
      branch: String(cd.branch),
    };
    try {
      at.recordVerdict(pull, review, head, riskOf(resultFile), leadExecutor(issue, run));
    } catch {
      // unreadable or not written: the next run reviews again
    }
  }

  /** The review text on the pull request: the reviewer only writes it into the verdict file (#1246). */
  function postReview(round: number, review: Verdict, head: string, content: string): void {
    const { marker, body } = reviewComment(round, review, head, content);
    try {
      at.commentOnce({ ...item(), id: Number(cd.number) }, marker, body);
    } catch {
      // a failing comment never stops the flow
    }
  }

  /** The note of a review round on the issue, as the loop writes it; `commentOnce` posts its marker once. */
  function noteRound(round: number, review: Verdict, head: string, url: string): void {
    const { marker, body } = reviewNote(round, review, head, url);
    try {
      tracker.commentOnce(item(), marker, body);
    } catch {
      // a failing comment never stops the flow
    }
  }

  /**
   * A conflict at the merge: one repair session on the pull request branch while the limits gate allows it (the
   * loop's `repairConflict`), guarded as every session on an open pull request; a second conflict hands over.
   */
  async function repairConflict(merge: GateResult): Promise<Action> {
    // as the loop: the gate is read first; a conflict gone by now sends the same reviewed head to the merge gate
    // again (a wait of the retry limit), never a repair session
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
    const limit = gates.limits({ events: all, issue, kind: 'conflict', repo });
    if (limit.result === 'owner') return handOver(`${merge.reason} (${limit.reason})`, 'limits');
    const stop =
      decide('limits', limit) ?? decide('stage', gates.stage(at, item(), 'implementing'));
    if (stop) return stop;
    const open = at.pullOf(item()) ?? { ...pull, branch: String(cd.branch) };
    const held = await beforeSession(at, open);
    if (held) return held;
    const d = fieldsOf(started, 'deliver');
    // the risk known before the repair: a repair session never lowers it (repairLeft keeps the higher one)
    const risk = riskOf(resultFile);
    emit('step.started', {
      task,
      step: { name: REPAIR_STEP, text: `conflict repair of ${head}: ${merge.reason}` },
      deliver: {
        role: 'implementer',
        base,
        branch: open.branch || String(cd.branch),
        model: d.model,
        resultFile,
        head,
        counted: 'conflict',
        ...(risk && { risk }),
        ...(backmerge && { backmerge }),
      },
    });
    return startAction(issue, all.at(-1)!);
  }

  /**
   * After the repair session: a conflict left, or no new head, sets the issue aside; else the risk level before the
   * repair is kept when it is higher, and the new head goes to a review round of its own.
   */
  function repairLeft(open: Pull): Action | undefined {
    let gate: ReturnType<Tracker['gate']> | undefined;
    try {
      gate = at.gate(open);
    } catch {
      // unreadable: the merge gate reads it again after the review
    }
    if (gate?.state === 'conflict') return end(`conflict not repaired: ${gate.detail}`);
    if (at.compareRefs(open).head === str(cd.head))
      return end(`conflict not repaired: the ${REPAIR_STEP} pushed no new head`);
    const before = str(cd.risk);
    const level = riskOf(resultFile);
    if (before && RISK_LEVELS.indexOf(before) > RISK_LEVELS.indexOf(level ?? '')) {
      mkdirSync(runDir, { recursive: true });
      writeFileSync(resultFile, `${JSON.stringify({ risk: { level: before } })}\n`);
    }
    return undefined;
  }

  const started = implement ?? current;
  const name = stepName(current);
  const cd = fieldsOf(current, 'deliver');
  const role = String(cd.role) as Role;
  // a step that ran before (a restart writes a new `step.started`): only what follows it belongs to it
  const after = (event: RunEvent) => seqOf(event) > seqOf(current);
  const isFinished = ofType('step.finished').some(
    (event) => stepName(event) === name && after(event),
  );
  const workers = all.filter((event) => event.type === 'deliver.worker');

  const base = String(fieldsOf(started, 'deliver').base);
  const at = await (input.trackerAt ?? (() => tracker))(base);

  if (!isFinished) {
    const worker = workers.find((event) => {
      const d = fieldsOf(event, 'deliver');
      return d.issue === issue && d.step === name && after(event);
    });
    if (!worker) {
      // a handle is taken only as the answer to this start: no state, report or answer, the name asked for, and no
      // handle the run knows already (of this issue or another one)
      const known = new Set(workers.map((event) => fieldsOf(event, 'deliver').handle));
      const startAnswer =
        result?.handle !== undefined &&
        result.state === undefined &&
        result.report === undefined &&
        result.answer === undefined &&
        (result.name === undefined || result.name === workerName(issue, current));
      if (startAnswer && !known.has(result.handle)) {
        emit('deliver.worker', {
          deliver: { repo, issue, role, step: name, handle: result.handle },
        });
        return { do: 'wait-any', handles: [result.handle!], timeout: budget };
      }
      // the host refused the start: no hand-over, the issue keeps its stage and the next run starts again
      if (!result?.handle && result?.error)
        return finish(`the ${role} did not start: ${result.error}`, { refused: true });
      // a handle that is no answer to this start: a repeated call returns the start again, within the budget
      if (result?.handle !== undefined && elapsed(current) >= budget)
        return end(
          `the ${role} did not start: no handle for ${workerName(issue, current)} within ${budget / 60} min`,
        );
      return startAction(issue, current);
    }
    // a worker of the lead before the resume: it is gone, its handle is never waited for. What it left counts.
    const stale = seqOf(worker) < seqOf(resumed);
    /** The stale worker's step once more, counted as a timeout. */
    const restartStale = async (): Promise<Action> => {
      // one repair session per issue and run: a repair without its pull request is not run again
      if (name === REPAIR_STEP)
        return end(
          `conflict not repaired: the ${REPAIR_STEP} of the lead before left no pull request`,
        );
      const limit = gates.limits({ events: all, issue, kind: 'timeout', repo });
      if (limit.result === 'pass')
        return again(
          current,
          'timeout',
          `one more session: the ${role} of the lead before is gone`,
        );
      if (limit.result !== 'owner') return decide('limits', limit)!;
      return handOver(`session failed: the ${role} of the lead before left no result`, 'limits');
    };
    if (stale) {
      const open = role === 'implementer' ? at.pullOf(item()) : undefined;
      const known =
        open ??
        (role === 'reviewer' ? ({ id: Number(cd.number), url: String(cd.pr) } as Pull) : undefined);
      const merged = mergedOf(at, known);
      if (merged) {
        pr = merged.url;
        return finishMerged();
      }
      if (role === 'implementer' && !open) return restartStale();
      // a fix round that pushed nothing: the pull request is still at the commit the review asked changes for
      const asked = str(fieldsOf(reviews.at(-1), 'deliver').head);
      if (open && name.startsWith('fix-') && asked === at.compareRefs(open).head)
        return restartStale();
    }
    if (!stale) {
      const handle = String(fieldsOf(worker, 'deliver').handle);
      const answer = result?.handle === handle ? result : undefined;
      // the session budget: a timeout or a question waits again within it; the worker may still push, so no second
      // worker starts on its branch
      const left = budget - elapsed(worker);
      const wait = (): Action =>
        left > 0
          ? { do: 'wait-any', handles: [handle], timeout: Math.max(60, Math.ceil(left)) }
          : handOver('session timeout', undefined, { word: 'timeout' });
      if (answer?.answer === 'owner')
        return handOver(
          `needs-decision: the ${role} asks what only the owner answers: ${quoted(answer.question ?? 'no question given')}`,
        );
      if (answer?.answer) return wait();
      if (answer?.report === undefined) {
        if (answer?.state === 'done') return { do: 'read-result', handle };
        if (answer?.state === 'blocked')
          return left > 0
            ? { do: 'read-result', handle, question: answer.question ?? 'no question given' }
            : wait();
        if (answer?.state === 'timeout') return wait();
        if (answer?.state === 'error' || answer?.state === 'gone') {
          // one repair session per issue and run: neither a harness failure nor a session timeout starts another
          if (name === REPAIR_STEP)
            return answer.timedOut
              ? handOver('session timeout', undefined, { word: 'timeout' })
              : end(
                  `conflict not repaired: ${answer.state === 'error' && answer.failure === 'harness' ? 'a harness failure' : `session failed (${answer.state})`}`,
                );
          // a harness failure the loop named has its own limit: the timeout limit stays for the sessions that hang
          const harness = answer.state === 'error' && answer.failure === 'harness';
          const kind = harness ? 'harness' : 'timeout';
          const limit = gates.limits({ events: all, issue, kind, repo });
          const ended = harness
            ? 'a harness failure'
            : answer.timedOut
              ? 'a session timeout'
              : answer.state;
          if (limit.result === 'pass')
            return again(current, kind, `one more session after ${ended}`);
          if (limit.result !== 'owner') return decide('limits', limit)!;
          return handOver(
            harness
              ? `${limit.reason}: the ${role} ended without a result`
              : answer.timedOut
                ? 'session timeout'
                : `session failed: the ${role} ended without a result (${answer.state})`,
            'limits',
          );
        }
        return wait();
      }
      if (!answer.report.trim()) return end(`the ${role} left no report: the work is not done`);
    }
    // the report is a claim: what counts is the pull request and the verdict file the gates read
    let text = `${name === 'implement' ? 'implementer' : name} finished${stale ? ' (its lead is gone, the pull request is open)' : ''}`;
    let recorded: Body = {};
    if (role === 'reviewer') {
      // the file of this round for the commit it reviewed; the head of the pull request is checked before the merge
      const head = String(cd.head);
      const content = readIfThere(String(cd.verdictFile));
      const checked = gates.verifyVerdict({ content, reviewedHead: head, prHead: head });
      const verdict =
        checked.result === 'pass'
          ? 'approve'
          : Array.isArray(checked.evidence.findings)
            ? 'changes'
            : undefined;
      const round = String(fieldsOf(current, 'step').n);
      if (!verdict) {
        if (stale) return restartStale();
        // the retries of this step's own round count, whatever `n` an earlier version gave it
        const limit = gates.limits({
          events: all,
          issue,
          kind: 'review',
          repo,
          round: Number(fieldsOf(current, 'step').n),
        });
        if (limit.result === 'pass')
          return again(current, 'review', `review round ${round}: ${checked.reason}, one retry`);
        const failed = () => failedRound(current);
        if (limit.result !== 'owner') {
          failed();
          return decide('limits', limit)!;
        }
        return handOver(`review failed: ${checked.reason}`, 'limits', { before: failed });
      }
      text = `review round ${round}: ${verdict}`;
      recorded = roundRecord(verdict, head, String(cd.verdictFile), content!);
      // the verdict the gate verified, never the file read again
      const { findings, unmet } = checked.evidence;
      const review: Verdict = {
        verdict,
        findings: Array.isArray(findings) ? (findings as Verdict['findings']) : [],
        unmet: Array.isArray(unmet) ? (unmet as string[]) : [],
      };
      // before the mark: the retro takes the comment before a `changes` mark as the review of the round
      postReview(Number(round), review, head, content!);
      recordMark(head, review);
      // before the event, as the mark: a lead that dies in between writes the same marker again
      noteRound(Number(round), review, head, String(cd.pr));
    }
    emit(
      'step.finished',
      { task, step: { ...fieldsOf(current, 'step'), name, text }, ...recorded },
      text.endsWith('changes') ? 'warning' : 'success',
    );
  }

  if (role === 'implementer') {
    // the implementer finished: its pull request goes to review, a fix round to the next one
    const pull = at.pullOf(item());
    // the implementer asked a question (the `needs-decision` label): an open pull request is no answer to it
    if (tracker.needsDecision(item())) {
      if (pull) pr = pull.url;
      return handOver('needs-decision', undefined, {
        word: '',
        head: pull ? at.compareRefs(pull).head : 'none',
      });
    }
    if (!pull) return end('session ended without a pull request');
    pr = pull.url;
    const target = at.pullRequest(pull.id).base;
    if (target !== base) return end(`the pull request goes into ${target}, not into ${base}`);
    if (name === REPAIR_STEP) {
      const left = repairLeft(pull);
      if (left) return left;
    }
    const held = await beforeSession(at, pull);
    if (held) return held;
    const stop = decide('stage', gates.stage(at, item(), 'review'));
    if (stop) return stop;
    const head = at.compareRefs(pull).head;
    // numbered over the whole run as the limits gate numbers it, a restart too: the retry limit of a round applies,
    // and the verdict file of an earlier round is never removed or read as this one
    const round = reviewRound(all, issue, repo);
    const verdictFile = path.join(runDir, `${issue}.review-${round}.json`);
    rmSync(verdictFile, { force: true });
    const body = tracker.issue({ repo, number: issue })?.body ?? '';
    const picked = reviewModel(at, pull, head, body);
    const feature = readFeature(round, false);
    const failed = 'problem' in feature;
    const start = () =>
      emit('step.started', {
        task,
        step: { name: `review-${round}`, n: round, text: `review round ${round} of ${head}` },
        deliver: {
          role: 'reviewer',
          base,
          branch: pull.branch,
          pr: pull.url,
          number: pull.id,
          head,
          ...picked,
          verdictFile,
          ...(!failed && feature.file && { featureFile: feature.file }),
          // a failed read before this attempt used the retry of the round
          ...((failed || feature.retried) && { counted: 'review' }),
        },
      });
    if (failed)
      return handOver(`review failed: ${feature.problem}`, 'limits', {
        head,
        before: () => {
          start();
          failedRound(all.at(-1)!);
        },
      });
    start();
    return startAction(issue, all.at(-1)!);
  }

  // the review finished: verdict, guard, merge, each a gate; only the commit of this round is merged
  const head = String(cd.head);
  const verdictFile = String(cd.verdictFile);
  const pull: Pull = { id: Number(cd.number), title: '', url: String(cd.pr), branch: '' };
  const merging = ofType('step.started').find(
    (event) => stepName(event) === 'merge' && after(event),
  );
  if (!merging) {
    const verdict = gates.verifyVerdict({
      content: readIfThere(verdictFile),
      reviewedHead: head,
      prHead: at.compareRefs(pull).head,
    });
    const { findings, unmet } = verdict.evidence;
    if (verdict.result === 'fail' && Array.isArray(findings)) {
      // the review asks for changes: a fix round while the limits gate allows one
      const limit = gates.limits({ events: all, issue, kind: 'fix', repo });
      if (limit.result === 'owner') {
        const line = findingsLine({
          verdict: 'changes',
          findings,
          unmet: Array.isArray(unmet) ? unmet : [],
        } as Verdict);
        // the findings are text of an agent: it never ends the reason, whose ending decides about a hand-over
        return handOver(`${limit.reason} (${line})`, 'limits');
      }
      const stop = decide('limits', limit) ?? decide('stage', gates.stage(at, item(), 'changes'));
      if (stop) return stop;
      // the fix round works on the open pull request: checked before its session
      const open = at.pullOf(item()) ?? { ...pull, branch: String(cd.branch) };
      const held = await beforeSession(at, open);
      if (held) return held;
      const n = Number(limit.evidence.count) + 1;
      const d = fieldsOf(started, 'deliver');
      // the risk of an earlier round never reaches guard or merge: without a new result the guard hands over
      rmSync(resultFile, { force: true });
      emit('step.started', {
        task,
        step: { name: `fix-${n}`, n, text: `fix round ${n} of ${Number(limit.evidence.limit)}` },
        deliver: {
          role: 'implementer',
          base,
          branch: d.branch,
          model: d.model,
          ...(str(d.effort) && { effort: d.effort }),
          resultFile,
          reviewFile: verdictFile,
          counted: 'fix',
          ...(backmerge && { backmerge }),
        },
      });
      return startAction(issue, all.at(-1)!);
    }
    const busy = input.merging?.();
    if (busy !== undefined)
      return {
        do: 'wait-any',
        handles: [],
        timeout: BACKOFF_S.min,
        why: `merge: waits for the merge of #${busy}`,
      };
    const stop =
      decide('verify-verdict', verdict) ??
      decide('stage', gates.stage(at, item(), 'approved')) ??
      decide(
        'guard',
        await gates.guard([
          String(pull.id),
          '--head',
          head,
          '--tracker',
          at.name,
          '--result-file',
          resultFile,
        ]),
      );
    if (stop) return stop;
    emit('step.started', {
      task,
      step: { name: 'merge', text: `merge of ${head}` },
      deliver: { head, closer: closerOf(at, base) },
    });
  }
  // a merge that began runs the merge gate only: it checks the verdict and the guard itself
  const mergeStart = merging ?? all.at(-1)!;
  const inMerge = (now() - (Date.parse(String(mergeStart.ts)) || now())) / 1000;
  const merge = await gates.mergeApproved([
    String(pull.id),
    head,
    '--verdict',
    verdictFile,
    '--result-file',
    resultFile,
    '--tracker',
    at.name,
    ...(inMerge > UNREPORTED_OK_S ? ['--unreported-ok'] : []),
  ]);
  if (merge.result !== 'pass' && merge.result !== 'retry') {
    // merged meanwhile (by an attempt before this call, or by a person): delivered, whatever the word says now
    let state: string | undefined;
    try {
      state = at.gate(pull).state;
    } catch {
      // unknown is not merged
    }
    if (state === 'merged') {
      emit('step.finished', { task, step: { name: 'merge', text: 'already merged' } }, 'success');
      return finishMerged();
    }
  }
  if (merge.result === 'fail' && merge.evidence.conflict === true) return repairConflict(merge);
  const notMerged = decide('merge-approved', merge);
  if (notMerged) return notMerged;
  // the gate names the commit only when this call merged it, not for an `already merged` pull request
  const performed = merge.evidence.sha === head;
  emit(
    'step.finished',
    {
      task,
      step: { name: 'merge', text: merge.reason },
      ...(performed && { deliver: { merged: head } }),
    },
    'success',
  );
  return finishMerged();
}
