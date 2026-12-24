// One issue from ready to merged, or to its owner, in one function (#1770, ADR 0029). `deliverIssue` reads the state
// from GitHub at every turn and keeps in memory only what this process did: the worker sessions it started, the verdict
// before, and an approval bound to the commit its own review saw. Nothing read from GitHub counts as an approval, so a
// restart reviews again. The states and their transitions are in `references/loop.md`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Tier, TIERS } from '../resolve-model.mts';
import { languageSkills, SKILL_DIR, skillBrief } from '../skill-path.mts';
import type { CheckState, IssueGitHub, IssueText, PullOfIssue, PullState } from './github.mts';
import { mergeMethodFor, stderrOf } from './github.mts';
import { type ReviewVerdict, type WorkerResult, parseReviewVerdict } from './results.mts';
import { parseWorkerResult } from './results.mts';
import { reviewBrief } from './review-brief.mts';
import { type SessionInput, type SessionResult, runSession } from './session.mts';
import type { Tone } from './output.mts';
import type { IssueWorktrees } from './worktree.mts';

/** Worker sessions of one issue, whatever started them. Reviews are not counted. */
export const BUDGET = 5;
/** Sessions up to this one run on the tier of the issue, the later ones on `strong`. */
export const ISSUE_TIER_SESSIONS = 3;
/** Checks are green only when two reads this far apart found them green: they register one after the other. */
export const GREEN_SPAN_MS = 60_000;
/** Needs you when no merge happened this long after the last change of the pull request. */
export const MERGE_LIMIT_MS = 60 * 60_000;
/** The pause between two reads while checks run or a merge is refused (#1792). */
export const POLL_MS = 60_000;
/** The longest pause: each read that finds pull request, head and checks unchanged adds `POLL_MS` up to this. */
export const POLL_MAX_MS = 180_000;

export const HANDOVER_LABEL = 'agent:handover';
export const READY_LABEL = 'ready';
/** The first line of the comment of a needs you of `day` (`YYYY-MM-DD`): a repeat on that day edits it. */
export const handoverMarker = (day: string) => `<!-- deliver-handover: ${day} -->`;

export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export type Model = { model: string; effort?: string };
/** Why a worker session starts: the first one, a review that asks for changes, a red check, a conflict, or a worker before it that ended without a pull request. */
export type WorkCause = 'new' | 'review' | 'check' | 'conflict' | 'no-result';
/** What a session is to the issue: its `n`-th worker (with its cause) or its `n`-th review. A reporter reads it. */
export type SessionStep =
  | { kind: 'work'; issue: number; n: number; cause: WorkCause; tier: Tier }
  | { kind: 'review'; issue: number; n: number; tier: Tier };
export type RunSession = <T>(
  input: SessionInput<T>,
  step: SessionStep,
) => Promise<SessionResult<T>>;

export type DeliverIssueInput = {
  issue: number;
  base: string;
  github: IssueGitHub;
  worktrees: IssueWorktrees;
  /** The model of a role at a tier: every session gets one (the harness default is never used). */
  model(role: 'implement' | 'review', tier: Tier): Model;
  /** The files of the sessions (issue, Feature, causes, verdicts, logs) go below this folder. */
  runDir: string;
  /** The environment of a session: the token of the GitHub App, never the way to mint one. */
  sessionEnv?(): Promise<NodeJS.ProcessEnv>;
  session?: RunSession;
  clock?: Clock;
  signal?: AbortSignal;
  /** A status line of the console; `tone` colours it. */
  log?(text: string, tone?: Tone): void;
  /** The `deliver` skill folder whose skills the sessions follow. */
  skillDir?: string;
  /** The checkout the loop runs in: its language skills count when the worktree has none (#1962). */
  root?: string;
  /** Called for each worker session whose brief lists no language skill. */
  onNoLanguageSkill?(): void;
  /** The approved issue this one is stacked on (ADR 0030): its branch, and what became of it in this run. */
  stack?: {
    issue: number;
    branch: string;
    predecessor(): 'approved' | 'merged' | 'lost';
  };
  /** Gets the deletion of the merged head branch, to run it once no stacked issue needs the branch; without it, at once. */
  deleteMerged?(drop: () => Promise<void>): Promise<void>;
  /** Where the issue is (ADR 0030): `merging` only for the approved head; the loop stacks a follow-up on it. */
  onState?(state: IssueState, pull?: { number: number; branch: string }): void;
};

export type IssueState = 'working' | 'reviewing' | 'merging';

export type IssueEnd =
  | { end: 'merged'; pull: number }
  | { end: 'needs you'; reason: string }
  | { end: 'waiting'; reason: string };

/** Its timer keeps the process alive: while every issue waits for its checks it is the only thing that does (#1772). */
export const realClock: Clock = {
  now: Date.now,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
};

/** The reviewed commit and the base its diff was read against. */
type Approval = { commit: string; base: string };

/** What the run of one issue holds in memory. */
type Run = DeliverIssueInput & {
  clock: Clock;
  session: RunSession;
  dir: string;
  issueFile: string;
  featureFile?: string;
  /** The texts of those files: a review brief carries their criteria (#1804). */
  issueText: string;
  featureText?: string;
  tier: Tier;
  /** The approved head a conflict worker or the base merge started from: the next review may be a short one. */
  conflictOf?: Approval;
  /** The tip of the base read after the predecessor merged and the retarget: a merged head must contain it. */
  retargeted?: string;
  /** The head the loop's own base merge pushed. */
  pushed?: string;
  /** Worker sessions started so far. */
  workers: number;
  reviews: number;
  previous?: string;
  approval?: Approval;
  /** The head the checks were first read green at, and when; `confirmed` after the second green read. */
  green?: { commit: string; at: number; confirmed?: boolean };
  /** The checks of the last read. */
  checks?: CheckState[];
  /** What the last read of `merging` saw and the pause after it. */
  poll?: { seen: string; ms: number };
  /** The approved commit the merge was handed to GitHub for, once (#1834); a refusal leaves the merge to the loop. */
  handedOff?: string;
};

/** Delivers one issue: a worker, the review, the merge, until it is merged or needs a person. */
export async function deliverIssue(input: DeliverIssueInput): Promise<IssueEnd> {
  const run = await begin(input);
  if ('end' in run) return run;
  for (;;) {
    const turn = await step(run);
    if (turn) return turn;
  }
}

/** Reads the issue once, writes it (and its Feature) as files and removes `agent:handover`. */
async function begin(input: DeliverIssueInput): Promise<Run | IssueEnd> {
  const { github, issue: nr } = input;
  const dir = path.join(input.runDir, `issue-${nr}`);
  mkdirSync(dir, { recursive: true });
  const issue = await github.issue(nr);
  const issueFile = path.join(dir, 'issue.md');
  const issueText = issueDocument(issue);
  writeFileSync(issueFile, issueText);
  const feature = await github.parent(nr);
  const featureFile = feature ? path.join(dir, 'feature.md') : undefined;
  const featureText = feature && issueDocument(feature);
  if (featureFile && featureText) writeFileSync(featureFile, featureText);
  const run: Run = {
    ...input,
    clock: input.clock ?? realClock,
    session: input.session ?? runSession,
    dir,
    issueFile,
    featureFile,
    issueText,
    featureText,
    tier: issueTier(issue.body) ?? 'standard',
    workers: 0,
    reviews: 0,
  };
  if (issue.state === 'closed') {
    const pulls = await github.pulls(nr, input.base);
    const merged = pulls.find((p) => p.state === 'merged' && p.base === input.base);
    return merged
      ? { end: 'merged', pull: merged.number }
      : needsYou(run, 'the issue is closed without a merged pull request');
  }
  await github.removeLabel(nr, HANDOVER_LABEL);
  return run;
}

const issueDocument = (issue: IssueText) => `# #${issue.number} ${issue.title}\n\n${issue.body}\n`;

/** One turn: reads the pull requests of the issue and does the one thing their state asks for. */
async function step(run: Run): Promise<IssueEnd | undefined> {
  const pulls = await run.github.pulls(run.issue, run.base);
  const merged = pulls.find((p) => p.state === 'merged' && p.closes && p.base === run.base);
  if (merged) return finish(run, merged, run.handedOff === merged.head);
  // merged into another issue's branch (#1882): the issue is not delivered into the base, nothing is closed
  const stacked = pulls.find((p) => p.state === 'merged' && p.base !== run.base);
  if (stacked)
    return needsYou(
      run,
      `pull request #${stacked.number} was merged into ${stacked.base}, not ${run.base}`,
    );
  // stacked (ADR 0030): what became of the predecessor, read between sessions
  const predecessor = run.stack && !run.retargeted ? run.stack.predecessor() : undefined;
  if (predecessor === 'lost')
    return {
      end: 'waiting',
      reason: `stacked on #${run.stack!.issue}, which needs you`,
    };
  const open = pulls.filter((p) => p.state === 'open');
  if (open.length > 1)
    return needsYou(
      run,
      `more than one open pull request: ${open.map((p) => `#${p.number}`).join(', ')}`,
    );
  // `pulls` holds only pull requests closed since the issue was last opened: an older attempt holds nothing back
  const newest = pulls.at(-1);
  if (open.length === 0 && newest?.state === 'closed')
    return needsYou(
      run,
      `pull request #${newest.number} was closed without a merge; to deliver the issue again, close and reopen it`,
    );
  const pull = open[0];
  if (predecessor === 'merged') {
    if (pull) return onBase(run, pull, true);
    // no pull request yet: a new one goes into the base
    run.stack = undefined;
  }
  if (!pull) return worker(run, undefined, undefined, run.workers === 0 ? 'new' : 'no-result');
  if (run.approval?.commit !== pull.head || run.approval.base !== pull.base) {
    run.approval = undefined;
    run.green = undefined;
    run.checks = undefined;
    return review(run, pull);
  }
  return merging(run, pull, run.approval);
}

/** Starts a worker session, with the cause (a verdict, a red check, a conflict) as its review file. */
async function worker(
  run: Run,
  open: PullOfIssue | undefined,
  cause: string | undefined,
  why: WorkCause,
): Promise<IssueEnd | undefined> {
  if (run.workers >= BUDGET)
    return needsYou(
      run,
      `the budget of ${BUDGET} worker sessions is used${cause ? `; the last cause: ${firstLine(cause)}` : ''}`,
    );
  run.workers++;
  run.onState?.('working', open);
  const n = run.workers;
  const tier: Tier = n <= ISSUE_TIER_SESSIONS ? run.tier : 'strong';
  // an open pull request is continued into its own base (#1882); a new one into the predecessor's branch or the base
  const base = open?.base ?? run.stack?.branch ?? run.base;
  const placed = open
    ? await run.worktrees.place(run.issue, open.branch, open.head)
    : await run.worktrees.place(run.issue, base);
  if ('needsYou' in placed) return needsYou(run, placed.needsYou);
  let reviewFile: string | undefined;
  if (why === 'conflict') run.conflictOf = open && { commit: open.head, base: open.base };
  if (cause !== undefined) {
    reviewFile = path.join(run.dir, `cause-${n}.md`);
    writeFileSync(reviewFile, cause);
  }
  const reviewArg = reviewFile ? ` --review-file ${reviewFile}` : '';
  const command = `/deliver ${run.issue} --base ${base} --issue-file ${run.issueFile}${reviewArg}`;
  const { model, effort } = run.model('implement', tier);
  const skillDir = run.skillDir ?? SKILL_DIR;
  const languages = languageSkills([placed.dir, ...(run.root ? [run.root] : [])], skillDir);
  if (languages.size === 0) run.onNoLanguageSkill?.();
  run.log?.(`#${run.issue} worker session ${n} of ${BUDGET} (${tier}, ${model})`);
  const result = await run.session<WorkerResult>(
    {
      // the skill file of this installation, the worktree guard and the scratch rule
      prompt: [
        ...skillBrief('deliver', command, ['implementation', 'lessons'], skillDir, languages),
        GUARD_BRIEF,
        SCRATCH_BRIEF,
      ].join('\n\n'),
      model,
      ...(effort && { effort }),
      cwd: placed.dir,
      env: await run.sessionEnv?.(),
      schema: path.join(skillDir, 'schema', 'worker-result.schema.json'),
      parse: parseWorkerResult,
      logFile: path.join(run.dir, `worker-${n}.log`),
      signal: run.signal,
    },
    { kind: 'work', issue: run.issue, n, cause: why, tier },
  );
  if (!result.ok) {
    if (result.cause === 'stopped') throw new Error(`#${run.issue}: stopped`);
    // the console has the result line of the session (main.mts)
    return undefined;
  }
  if (result.value.result === 'question')
    return needsYou(run, `the worker asks: ${result.value.text}`, true);
  if (result.value.result === 'blocked')
    return needsYou(run, `the worker is blocked: ${result.value.text}`);
  return undefined;
}

/** Reviews the head of the pull request on the strong tier; a review without a valid verdict is repeated once. */
async function review(run: Run, pull: PullOfIssue): Promise<IssueEnd | undefined> {
  run.onState?.('reviewing', pull);
  // no approval in this process for this head: auto-merge, from before a push or a restart, goes off (#1834)
  await disarm(run, pull.number, (await run.github.pull(pull.number)).autoMerge);
  const placed = await run.worktrees.place(run.issue, pull.branch, pull.head);
  if ('needsYou' in placed) return needsYou(run, placed.needsYou);
  const approved = run.conflictOf;
  run.conflictOf = undefined;
  // the diff is read against the pull request's base: a stacked one against the predecessor's branch (ADR 0030)
  const same =
    approved &&
    (await run.worktrees.sameDiff(
      placed.dir,
      pull.base,
      approved.commit,
      pull.head,
      approved.base,
    ));
  const merged = same ? approved.commit : undefined;
  // the short review needs no diff: it reads the merge itself
  const changes = merged
    ? undefined
    : await run.worktrees.changes(placed.dir, pull.base, pull.head);
  let verdict: ReviewVerdict | undefined;
  let detail = '';
  for (let attempt = 0; attempt < 2 && !verdict; attempt++) {
    const result = await reviewSession(run, pull, placed.dir, merged, changes);
    if (result.ok && result.value.head === pull.head) verdict = result.value;
    else if (result.ok) detail = `the review names ${result.value.head}, not the head ${pull.head}`;
    else if (result.cause === 'stopped') throw new Error(`#${run.issue}: stopped`);
    else detail = `${result.cause}: ${result.detail}`;
  }
  if (!verdict)
    return needsYou(run, `the review of ${pull.head} gave no valid verdict twice (${detail})`);
  const file = path.join(run.dir, `verdict-${run.reviews}.json`);
  writeFileSync(file, `${JSON.stringify(verdict, null, 2)}\n`);
  run.previous = file;
  await run.github.comment(pull.number, verdict.comment);
  if (verdict.verdict === 'changes')
    return worker(run, pull, JSON.stringify(verdict, null, 2), 'review');
  // the approval is bound to the commit the review saw, and lives in this process only
  run.approval = { commit: verdict.head, base: pull.base };
  return undefined;
}

/** A review session with the short brief of the loop (#1804); with `merged`, the approved head the base was merged into. */
async function reviewSession(
  run: Run,
  pull: PullOfIssue,
  cwd: string,
  merged: string | undefined,
  changes: { files: string; diff: string } | undefined,
) {
  run.reviews++;
  // every review on strong: on fast the first missed a raised baseline that strong found (#1804)
  const { model, effort } = run.model('review', 'strong');
  run.log?.(
    `#${run.issue} ${merged ? 'short review' : 'review'} ${run.reviews} of ${pull.head.slice(0, 7)} (strong, ${model})`,
  );
  const brief = reviewBrief({
    ...run,
    base: pull.base,
    head: pull.head,
    pull: pull.url,
    changes,
    approved: merged,
    previousText: run.previous && readFileSync(run.previous, 'utf8'),
  });
  return run.session<ReviewVerdict>(
    {
      prompt: [brief, GUARD_BRIEF, SCRATCH_BRIEF].join('\n\n'),
      model,
      ...(effort && { effort }),
      cwd,
      env: await run.sessionEnv?.(),
      schema: path.join(run.skillDir ?? SKILL_DIR, 'schema', 'review-verdict.schema.json'),
      parse: parseReviewVerdict,
      logFile: path.join(run.dir, `review-${run.reviews}.log`),
      signal: run.signal,
    },
    { kind: 'review', issue: run.issue, n: run.reviews, tier: 'strong' },
  );
}

/** The approved head: a conflict or a red check starts a worker, green checks merge exactly the approved commit. */
async function merging(
  run: Run,
  pull: PullOfIssue,
  approval: Approval,
): Promise<IssueEnd | undefined> {
  const { github, clock } = run;
  const state = await github.pull(pull.number);
  if (state.state !== 'open' || state.head !== approval.commit) return undefined;
  run.onState?.('merging', pull);
  // stacked on the predecessor's branch: the wait for its merge is no missing merge (ADR 0030)
  const stacked = pull.base !== run.base;
  const waits = stacked && run.stack !== undefined;
  // counted from the last change of the pull request, as GitHub records it: a restart counts the same
  const late = !waits && !(clock.now() - state.changedAt < MERGE_LIMIT_MS);
  if (late || stacked || state.mergeable === 'CONFLICTING')
    await disarm(run, pull.number, state.autoMerge);
  if (late)
    return needsYou(
      run,
      `no merge of #${pull.number} within ${MERGE_LIMIT_MS / 60_000} minutes after its last change`,
    );
  if (state.mergeable === 'CONFLICTING')
    return worker(run, pull, conflictCause(pull, pull.base), 'conflict');
  // never merged and never handed to auto-merge into another branch than the base
  if (stacked) return pause(run, state, JSON.stringify([state.head, state.mergeable]), true, waits);
  // formerly stacked: only a head that holds the base's tip after the predecessor's merge, so its checks ran after it
  if (run.retargeted && !(await run.worktrees.contains(run.issue, approval.commit, run.retargeted)))
    return run.pushed === approval.commit
      ? needsYou(run, `the base merge ${approval.commit} does not contain ${run.retargeted}`)
      : onBase(run, pull, false);
  const method = mergeMethodFor(run.base, await github.defaultBranch());
  // once per approval, and only with required checks: without them GitHub would merge before any check ran
  const handOff = !state.autoMerge && run.handedOff !== approval.commit;
  if (handOff && (await github.requiredChecks(run.base)).length > 0) {
    run.handedOff = approval.commit;
    const answer = await github.enableAutoMerge(pull.number, approval.commit, method);
    if (!answer.ok) run.log?.(`#${run.issue} auto-merge refused: ${answer.reason}`, 'warn');
    state.autoMerge = answer.ok;
  }
  if (state.autoMerge) return autoMerging(run, pull, approval.commit, state);
  // checks settled for this head (required ones green, or green twice): they are not read again
  const settled = run.green?.commit === approval.commit && run.green.confirmed && run.checks;
  const checks = settled || (await github.checks(approval.commit));
  run.checks = checks;
  const red = checks.filter((c) => c.state === 'fail');
  if (red.length > 0) return redChecks(run, pull, red);
  const now = clock.now();
  const required = settled ? [] : await github.requiredChecks(run.base);
  const passed = (name: string) => checks.some((c) => c.name === name && c.state === 'pass');
  const enough = settled || (required.length > 0 && required.every(passed));
  const green = enough || (checks.length > 0 && checks.every((c) => c.state === 'pass'));
  if (!green) run.green = undefined;
  else if (run.green?.commit !== approval.commit) run.green = { commit: approval.commit, at: now };
  let refused = false;
  if (run.green && (enough || now - run.green.at >= GREEN_SPAN_MS)) {
    run.green.confirmed = true;
    if (state.mergeable === 'MERGEABLE') {
      const answer = await github.merge(pull.number, approval.commit, method);
      if (answer.ok) return finish(run, pull, true);
      // a check may have been run again and turned red: the next turn reads the checks again
      run.green.confirmed = false;
      refused = true;
      run.log?.(
        `#${run.issue} merge of #${pull.number} refused, tried again: ${answer.reason}`,
        'warn',
      );
    }
  }
  // no backoff while checks run; an unchanged refused merge keeps it
  const seen = JSON.stringify([state.state, state.head, state.mergeable, checks]);
  return pause(run, state, seen, Boolean(green) || refused);
}

/** Sleeps `POLL_MS`, with `backoff` longer while `seen` stays unchanged; never past the merge limit unless `unlimited`. */
async function pause(
  run: Run,
  state: PullState,
  seen: string,
  backoff: boolean,
  unlimited = false,
) {
  const ms = backoff ? nextPoll(run, seen) : (run.poll = { seen, ms: POLL_MS }).ms;
  const left = unlimited ? ms : MERGE_LIMIT_MS - (run.clock.now() - state.changedAt);
  await run.clock.sleep(Math.max(1000, Math.min(ms, left)));
  return undefined;
}

/** `POLL_MS` after a change, else `POLL_MS` longer than the pause before, up to `POLL_MAX_MS`. */
function nextPoll(run: Run, seen: string): number {
  const ms = run.poll?.seen === seen ? Math.min(run.poll.ms + POLL_MS, POLL_MAX_MS) : POLL_MS;
  run.poll = { seen, ms };
  return ms;
}

/**
 * Auto-merge is on for the approved head (#1834): GitHub merges, the loop reads only the combined state of the checks,
 * and the single checks only when it is failure, for the worker. A red check turns auto-merge off before that worker.
 */
async function autoMerging(run: Run, pull: PullOfIssue, commit: string, state: PullState) {
  const rollup = await run.github.checkState(commit);
  const red =
    rollup === 'failure' ? (await run.github.checks(commit)).filter((c) => c.state === 'fail') : [];
  if (red.length > 0) {
    await disarm(run, pull.number, true);
    return redChecks(run, pull, red);
  }
  const seen = JSON.stringify([state.head, state.mergeable, rollup]);
  return pause(run, state, seen, rollup !== 'pending');
}

const conflictCause = (pull: PullOfIssue, base: string) =>
  `# Conflict\n\nThe branch ${pull.branch} of #${pull.number} conflicts with ${base}: merge origin/${base} into it. In a conflicting Markdown file keep the content of both sides and fix the surrounding text.\n`;

/**
 * After the predecessor merged (ADR 0030): retargets the pull request to the base once and reads the base's tip, then
 * merges `origin/<base>` into its branch and pushes; a conflict starts a worker. The approval is dropped: the new head
 * is reviewed, a short review when its diff against the base is the approved one against the predecessor's branch.
 */
async function onBase(
  run: Run,
  pull: PullOfIssue,
  retarget: boolean,
): Promise<IssueEnd | undefined> {
  const { github } = run;
  const approved = run.approval?.commit === pull.head ? run.approval : undefined;
  run.onState?.('working', pull);
  run.approval = undefined;
  run.green = undefined;
  run.checks = undefined;
  if (retarget) {
    await github.retarget(pull.number, run.base);
    run.retargeted = await github.tip(run.base);
    run.log?.(`#${run.issue} #${pull.number} retargeted to ${run.base}`);
  }
  // the loop pushes: auto-merge, set by anyone, would merge an unreviewed head
  await disarm(run, pull.number, (await github.pull(pull.number)).autoMerge);
  const merged = await run.worktrees.mergeBase(run.issue, pull.branch, pull.head, run.base);
  if ('needsYou' in merged) return needsYou(run, merged.needsYou);
  if ('head' in merged) run.pushed = merged.head;
  const cause = 'conflict' in merged && `${conflictCause(pull, run.base)}\n${merged.conflict}\n`;
  const end = cause ? await worker(run, { ...pull, base: run.base }, cause, 'conflict') : undefined;
  run.conflictOf = approved;
  return end;
}

/** Turns auto-merge off when it is on: before a session that may push, a review, or a needs you. */
async function disarm(run: Run, number: number, on: boolean): Promise<void> {
  if (!on) return;
  await run.github.disableAutoMerge(number);
  run.log?.(`#${run.issue} auto-merge of #${number} off`);
}

/** A check red on the tip of the base too needs a person; otherwise a worker gets the log tail. */
async function redChecks(
  run: Run,
  pull: PullOfIssue,
  red: CheckState[],
): Promise<IssueEnd | undefined> {
  const { github } = run;
  const base = await github.checks(await github.tip(run.base));
  const onBase = red.filter((c) => base.some((b) => b.name === c.name && b.state === 'fail'));
  if (onBase.length > 0)
    return needsYou(
      run,
      `red on ${run.base} too: ${onBase.map((c) => `${c.name} (${c.url})`).join(', ')}`,
    );
  const logs = await Promise.all(
    red.map(
      async (c) => `## ${c.name}\n\n${c.url}\n\n\`\`\`text\n${await github.log(c)}\n\`\`\`\n`,
    ),
  );
  return worker(run, pull, `# Red checks\n\n${logs.join('\n')}`, 'check');
}

/**
 * Deletes the head branch on GitHub (#1815) unless an open pull request has it as head or base. A head of `pulls` is a
 * branch of the repository itself. A failure is one log line.
 */
async function deleteBranch(run: Run, branch: string): Promise<void> {
  try {
    const open = await run.github.openBranches();
    if (open.some((p) => p.head === branch || p.base === branch)) return;
    await run.github.deleteBranch(branch);
  } catch (error) {
    const why = firstLine(stderrOf(error) || (error as Error).message);
    run.log?.(`#${run.issue} branch ${branch} not deleted: ${why}`, 'warn');
  }
}

/**
 * After the merge (or a merged pull request found): closes the issue, removes the label and the worktree, and after a
 * merge of this process the head branch too.
 */
async function finish(run: Run, pull: PullOfIssue, mergedNow: boolean): Promise<IssueEnd> {
  run.log?.(`#${run.issue} ${mergedNow ? 'merged' : 'found merged'}: ${pull.url}`, 'ok');
  try {
    // an error here starts no session: the next start sees the merged pull request and closes the issue
    await run.github.closeIssue(run.issue);
    await run.github.removeLabel(run.issue, HANDOVER_LABEL);
    const kept = await run.worktrees.remove(run.issue);
    if (kept) run.log?.(`#${run.issue} worktree kept: ${kept}`, 'warn');
  } catch (error) {
    run.log?.(`#${run.issue} after the merge: ${(error as Error).message}`, 'warn');
  }
  // a pull request only found merged may have got commits since: its branch stays
  if (mergedNow) {
    const drop = () => deleteBranch(run, pull.branch);
    await (run.deleteMerged?.(drop) ?? drop());
  }
  return { end: 'merged', pull: pull.number };
}

/** The label and one comment of today with the reason; safe to repeat. A question also removes `ready`. */
async function needsYou(run: Run, reason: string, question = false): Promise<IssueEnd> {
  const marker = handoverMarker(new Date(run.clock.now()).toISOString().slice(0, 10));
  run.log?.(`#${run.issue} needs you: ${reason}`, 'warn');
  await run.github.addLabel(run.issue, HANDOVER_LABEL);
  await run.github.upsertComment(run.issue, marker, `${marker}\n**Needs you.** ${reason}\n`);
  if (question) await run.github.removeLabel(run.issue, READY_LABEL);
  return { end: 'needs you', reason };
}

const firstLine = (text: string) => text.trim().split('\n')[0] ?? '';

const GUARD_BRIEF =
  "A worktree guard may refuse a command it cannot verify. Read files, and write the files of your worktree, with your file tool, never with a heredoc. Run each command plain and on its own, nothing chained with `&&`, `;` or a new line, and never `git -C` into the lead's checkout.";

// where a session puts its temporary files (#1298): the brief says it
const SCRATCH_BRIEF =
  'Scratch files (copies, logs, downloads, helper scripts) go below `$TMPDIR`, never to a fixed `/tmp/<name>` path: make one directory of your own with `mktemp -d "${TMPDIR:-/tmp}/scratch.XXXXXX"` (PowerShell: below `[IO.Path]::GetTempPath()`) and, before your final report, also after a failure, remove that directory and nothing else of the temp dir.';

/** The tier of the first `Tier: <tier> — <reason>` line of an issue body; `undefined` without one of the tiers. */
export function issueTier(body: string): Tier | undefined {
  const named = /^Tier:[ \t]*([A-Za-z0-9_-]*)/m.exec(body)?.[1]?.toLowerCase();
  return TIERS.find((tier) => tier === named);
}
