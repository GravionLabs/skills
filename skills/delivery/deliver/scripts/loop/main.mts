#!/usr/bin/env node
// The command line of the loop (#1771, ADR 0029): selects the issues, starts each that may start with `deliverIssue`
// and reports the run as agent-events (profile `deliver@3`; a report only, no decision reads one). Arguments, limits,
// exit codes and events are described in `references/loop.md`.
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { eventsDirectory, pruneRuns, runOrigin } from '../event-dir.mts';
import { type Emit, openEvents, type Tone as EventTone, uuid7 } from '../events.mts';
import { readMachineConfig, trustedRepos } from '../machine-config.mts';
import { type AppReads, appKeyOf, appReads, mintReadToken } from './app-token.mts';
import { MachineSlots, slotsDirectory } from '../machine-slots.mts';
import { readConfiguredBase } from '../project-config.mts';
import { type ConfigLayer, readLayers, resolveModel, type Tier } from '../resolve-model.mts';
import { repositoryRuns, repositorySlug } from '../state-dir.mts';
import { addCount, createGitHub, ghBudget, noCounts } from './github.mts';
import type { GhBudget, GhCounts, IssueGitHub } from './github.mts';
import { DEFAULT_HARNESS } from './harness/index.mts';
import type { TrackedIssue } from './requires.mts';
import { realClock, deliverIssue, HANDOVER_LABEL, handoverMarker } from './issue.mts';
import type { Clock, IssueEnd, IssueState, RunSession } from './issue.mts';
import { createSelect, holdReason, parseTargets, resolveBase } from './select.mts';
import { type SelectGitHub, SelectionError, selection, type Target } from './select.mts';
import { colourOn, type Console, createConsole, resultLine, type Tone } from './output.mts';
import { waitLine } from './output.mts';
import { runSession } from './session.mts';
import { overlaps, parseTouches } from '../touches.mts';
import { type IssueWorktrees, issueWorktrees } from './worktree.mts';

export const USAGE =
  'usage: deliver-loop <issue|feature|milestone>... [--base <branch>] [--watch] [--dry-run]';
export const EXIT = {
  done: 0,
  failed: 1,
  needsYou: 2,
  usage: 64,
  stopped: 130,
} as const;
/** How often `--watch` reads the selection again. */
export const WATCH_MS = 60_000;
/** Sessions in a row, over all issues, that end without a result before the run ends. */
export const NO_RESULT_LIMIT = 3;
export const DEFAULT_SESSIONS = 4;
export const PROFILE = 'deliver@3';

export type Options = {
  targets: Target[];
  base?: string;
  watch: boolean;
  dryRun: boolean;
};

/** What the loop reads and writes outside this process. Tests replace it (`DELIVER_LOOP_FAKES`). */
export type World = {
  issues: IssueGitHub;
  select: SelectGitHub;
  worktrees: IssueWorktrees;
  clock?: Clock;
};

/** The arguments; a wrong one throws a `SelectionError` (exit 64). */
export function parseCommandLine(argv: string[]): Options {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        base: { type: 'string' },
        watch: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    throw new SelectionError((error as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.base !== undefined && !/^[\w./-]+$/.test(values.base))
    throw new SelectionError(`--base ${values.base} is no branch name`);
  return {
    targets: parseTargets(positionals),
    ...(values.base !== undefined && { base: values.base }),
    watch: values.watch === true,
    dryRun: values['dry-run'] === true,
  };
}

/** `sessions` of the machine config, read as its old name `machineSessions` too; default 4. */
export function machineSessions(
  config: { sessions?: unknown; machineSessions?: unknown } = {},
): number {
  const value = config.sessions ?? config.machineSessions ?? DEFAULT_SESSIONS;
  if (!Number.isInteger(value) || (value as number) < 1)
    throw new SelectionError(
      `sessions of the machine config is a whole number from 1: ${JSON.stringify(value)}`,
    );
  return value as number;
}

/** What one run holds; its maps are the summary. */
type Ledger = {
  /** Selected issues once seen, for the progress. */
  seen: Set<number>;
  /** Issues started in this run, for the progress bar. */
  started: number;
  running: Map<number, Promise<void>>;
  /** The `Touches:` paths of each issue started in this run. */
  touches: Map<number, string[]>;
  merged: Map<number, string>;
  needsYou: Map<number, string>;
  waiting: Map<number, string>;
  /** Where each started issue is, with the branch of its pull request (ADR 0030); kept after its end. */
  states: Map<number, { state: IssueState; branch?: string }>;
  /** A follow-up and the issue it was started stacked on. */
  stacked: Map<number, number>;
  /** A running follow-up and the issue whose branch it holds. */
  holds: Map<number, number>;
  /** The deletions of merged branches that have not run yet, by issue. */
  drops: Map<number, () => Promise<void>>;
  /** Wakes `drive` to read the selection again: an issue was approved. */
  wake(): void;
  noResults: number;
  /** The run said that no language skill is installed. */
  noLanguageSkill?: boolean;
  failed?: string;
};

type Context = {
  options: Options;
  /** The checkout the loop runs in. */
  root: string;
  base: string;
  repo: string;
  world: World & { clock: Clock };
  runDir: string;
  emit: Emit;
  log: (text: string, tone?: Tone) => void;
  out: Console;
  slots: MachineSlots;
  layers: ConfigLayer[];
  controller: AbortController;
  /** The `gh` counts of the issue whose work runs (`AsyncLocalStorage`) and of the run. */
  gh: GhTally;
  /** Runs `fn` after every merge before it has ended: one merge at a time. */
  oneMerge<T>(fn: () => Promise<T>): Promise<T>;
};

/** Where the `gh` calls of a run are counted: per issue by the async context of its work, and in all. */
type GhTally = {
  issue: AsyncLocalStorage<GhCounts>;
  total: GhCounts;
  budget: GhBudget;
  /** The console of the run once it is open: a wait for the quota says so there. */
  log: (text: string) => void;
};

function ghTally(): GhTally {
  const issue = new AsyncLocalStorage<GhCounts>();
  const total = noCounts();
  const budget = ghBudget((kind, route, token, n) => {
    for (const counts of [total, issue.getStore()])
      if (counts) addCount(counts, kind, route, token, n);
  });
  return { issue, total, budget, log: (text) => console.log(text) };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const task = (nr: number) => `issue-${nr}`;

/** The model of a role at a tier from the config layers; every session gets one. */
function modelOf(layers: ConfigLayer[], role: 'implement' | 'review', tier: Tier) {
  const { model, effort } = resolveModel({ role, tier, layers });
  return { model, ...(effort && { effort }) };
}

/**
 * A clock whose sleep ends with an error when the run is stopped: a stopped issue does nothing more. Each sleep removes
 * its listener from `signal` when it ends, so a long wait adds none (#1772).
 */
export function stoppable(clock: Clock, signal: AbortSignal): Clock {
  return {
    now: () => clock.now(),
    async sleep(ms) {
      if (signal.aborted) throw new Error('stopped');
      let onAbort = () => {};
      const aborted = new Promise<void>((done) => {
        onAbort = () => done();
        signal.addEventListener('abort', onAbort, { once: true });
      });
      try {
        await Promise.race([clock.sleep(ms), aborted]);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
      if (signal.aborted) throw new Error('stopped');
    },
  };
}

/** Every session of the run: it waits for a machine slot, holds it while it runs and reports its step. */
function sessionOf(ctx: Context, ledger: Ledger): RunSession {
  return async (input, step) => {
    const name = `${step.kind}-${step.n}`;
    const release = await ctx.slots.acquire(
      () => ctx.log(`#${step.issue} ${name} waits for a free session slot`, 'dim'),
      () => ctx.controller.signal.aborted,
    );
    try {
      if (ctx.controller.signal.aborted)
        return {
          ok: false,
          cause: 'stopped',
          detail: 'stopped before the session started',
        };
      const handle = `${task(step.issue)}-${name}`;
      const role = step.kind === 'work' ? 'implementer' : 'reviewer';
      ctx.emit('step.started', {
        task: task(step.issue),
        step: { name, n: step.n, text: `${role} session ${step.n}` },
        deliver: {
          tier: step.tier,
          model: input.model,
          ...(step.kind === 'work' && { cause: step.cause }),
        },
      });
      ctx.emit('deliver.worker', {
        deliver: {
          repo: ctx.repo,
          issue: step.issue,
          role,
          step: name,
          handle,
          name: `#${step.issue} ${role}`,
        },
      });
      const result = await runSession({
        ...input,
        onSessionId: (id) => {
          ctx.emit('deliver.session', {
            deliver: {
              handle,
              session: { harness: DEFAULT_HARNESS.name, id, cwd: input.cwd },
            },
          });
          input.onSessionId?.(id);
        },
        onShow: (line) => ctx.out.session(step.issue, line),
      });
      const line = resultLine(step, result);
      ctx.log(line.text, line.tone);
      // with the commit the verdict is for: `retro` checks a merged head against it
      const review =
        result.ok && step.kind === 'review'
          ? (result.value as { verdict: unknown; head: unknown })
          : undefined;
      ctx.emit(
        'step.finished',
        {
          task: task(step.issue),
          step: { name, n: step.n },
          outcome: result.ok ? 'succeeded' : result.cause === 'stopped' ? 'cancelled' : 'failed',
          ...(!result.ok && {
            text: `${result.cause}: ${result.detail}`.slice(0, 1000),
          }),
          ...(review && {
            deliver: { verdict: review.verdict, head: review.head },
          }),
        },
        result.ok ? 'neutral' : 'warning',
      );
      countResult(ctx, ledger, result.ok || result.cause === 'stopped');
      return result;
    } finally {
      release();
    }
  };
}

/** Counts the sessions in a row without a result; the third ends the run. */
function countResult(ctx: Context, ledger: Ledger, ok: boolean) {
  ledger.noResults = ok ? 0 : ledger.noResults + 1;
  if (ledger.noResults < NO_RESULT_LIMIT || ledger.failed) return;
  ledger.failed = `${NO_RESULT_LIMIT} sessions in a row ended without a result`;
  ctx.log(`run ends: ${ledger.failed}`, 'bad');
  ctx.controller.abort();
}

/** The GitHub of one issue: its merge waits for every other merge into the base and is reported as the step `merge`. */
function oneMergeAtATime(ctx: Context, nr: number): IssueGitHub {
  const github = ctx.world.issues;
  const merge: IssueGitHub['merge'] = (number, commit, method) =>
    ctx.oneMerge(async () => {
      ctx.emit('step.started', {
        task: task(nr),
        step: {
          name: 'merge',
          text: `merge #${number} at ${commit.slice(0, 7)}`,
        },
      });
      const answer = await github.merge(number, commit, method);
      ctx.emit(
        'step.finished',
        {
          task: task(nr),
          step: { name: 'merge' },
          outcome: answer.ok ? 'succeeded' : 'failed',
          ...(!answer.ok && { text: answer.reason.slice(0, 1000) }),
        },
        answer.ok ? 'success' : 'warning',
      );
      return answer;
    });
  return { ...github, merge };
}

/** Starts one issue; its end goes into the ledger. An error ends this issue as needs you, the others go on. */
function start(
  ctx: Context,
  ledger: Ledger,
  issue: { number: number; title: string; url: string },
  open: number,
  on?: number,
) {
  const nr = issue.number;
  const branch = on === undefined ? undefined : ledger.states.get(on)?.branch;
  const stack = on !== undefined && branch !== undefined && { issue: on, branch, predecessor };
  // what became of the predecessor (ADR 0030): a stopped one is lost too
  function predecessor() {
    if (ledger.merged.has(on!)) return 'merged' as const;
    return ledger.running.has(on!) ? ('approved' as const) : ('lost' as const);
  }
  if (stack) {
    ledger.stacked.set(nr, on!);
    ledger.holds.set(nr, on!);
  }
  ctx.emit('task.started', {
    task: task(nr),
    subject: {
      kind: 'github.issue',
      id: `${ctx.repo}#${nr}`,
      title: `#${nr} ${issue.title}`,
      url: issue.url,
    },
  });
  ledger.started++;
  ctx.out.progress(ledger.started, Math.max(ledger.seen.size, ledger.started));
  const how = stack ? `stacked on #${on} (${branch})` : `(${open} open)`;
  ctx.log(`#${nr} start: ${issue.title} ${how}`, 'bold');
  const counts = noCounts();
  const work = ctx.gh.issue.run(counts, () =>
    deliverIssue({
      issue: nr,
      base: ctx.base,
      github: oneMergeAtATime(ctx, nr),
      worktrees: ctx.world.worktrees,
      model: (role, tier) => modelOf(ctx.layers, role, tier),
      runDir: ctx.runDir,
      session: sessionOf(ctx, ledger),
      clock: ctx.world.clock,
      signal: ctx.controller.signal,
      log: ctx.log,
      root: ctx.root,
      onNoLanguageSkill: () => {
        if (!ledger.noLanguageSkill)
          ctx.log('no language skill is installed: run `/skills-manage <stack>`', 'warn');
        ledger.noLanguageSkill = true;
      },
      ...(stack && { stack }),
      deleteMerged: (drop) => {
        ledger.drops.set(nr, drop);
        return dropBranches(ledger);
      },
      onState: (state, pull) => {
        const was = ledger.states.get(nr);
        ledger.states.set(nr, { state, branch: pull?.branch ?? was?.branch });
        if (state === 'merging' && was?.state !== 'merging') ledger.wake();
      },
    })
      .catch(async (error): Promise<IssueEnd | 'stopped'> => {
        if (ctx.controller.signal.aborted) return 'stopped';
        return {
          end: 'needs you',
          reason: await errorEnd(ctx, nr, message(error)),
        };
      })
      .then((end) => finish(ctx, ledger, nr, end, counts))
      .finally(async () => {
        // however it ended, it needs its predecessor's branch no more; still running until that one is deleted
        ledger.holds.delete(nr);
        await dropBranches(ledger);
        ledger.running.delete(nr);
      }),
  );
  ledger.running.set(nr, work);
}

/**
 * Deletes each merged branch that no running follow-up holds. The hold lasts to the follow-up's end, not only to its
 * retarget: the short review after it reads the predecessor's branch.
 */
async function dropBranches({ holds, drops, states }: Ledger): Promise<void> {
  for (const [nr, drop] of drops) {
    if ([...holds.values()].includes(nr)) continue;
    drops.delete(nr);
    // its branch is going: nothing stacks on it any more
    states.delete(nr);
    await drop();
  }
}

/** The label and the comment of a needs you after an error, as far as GitHub takes them. */
async function errorEnd(ctx: Context, nr: number, error: string): Promise<string> {
  const reason = `error: ${error}`;
  ctx.log(`#${nr} needs you: ${reason}`, 'warn');
  const marker = handoverMarker(new Date(ctx.world.clock.now()).toISOString().slice(0, 10));
  try {
    await ctx.world.issues.addLabel(nr, HANDOVER_LABEL);
    await ctx.world.issues.upsertComment(nr, marker, `${marker}\n**Needs you.** ${reason}\n`);
  } catch (more) {
    ctx.log(`#${nr} the needs you could not be written: ${message(more)}`, 'bad');
  }
  return reason;
}

function finish(ctx: Context, ledger: Ledger, nr: number, end: IssueEnd | 'stopped', gh: GhCounts) {
  const finished = (outcome: string, text: string, deliver: object = {}, tone?: EventTone) => {
    const body = {
      task: task(nr),
      outcome,
      text: text.slice(0, 1000),
      deliver: { ...deliver, gh },
    };
    ctx.emit('task.finished', body, tone);
  };
  if (end === 'stopped') return finished('cancelled', 'stopped');
  // stacked on an issue that ended without a merge (ADR 0030): no end of its own, it waits again
  if (end.end === 'waiting') {
    ledger.waiting.set(nr, end.reason);
    ctx.log(waitLine(nr, end.reason, ctx.repo), 'dim');
    return finished('cancelled', `waiting: ${end.reason}`);
  }
  if (end.end === 'merged') {
    ledger.merged.set(nr, `pull request #${end.pull}`);
    finished('succeeded', `merged #${end.pull}`, { end: 'merged', pull: end.pull }, 'success');
    ctx.emit('progress', {
      done: ledger.merged.size,
      total: ledger.seen.size,
      label: 'issues',
    });
    return;
  }
  ledger.needsYou.set(nr, end.reason);
  const text = `#${nr} needs you: ${end.reason}`.slice(0, 1000);
  const attention = {
    id: `needs-you-${nr}`,
    reason: 'deliver.needs-you',
    text,
    needsYou: true,
  };
  ctx.emit('attention', attention, 'warning');
  const deliver = { end: 'needs you', reason: end.reason.slice(0, 1000) };
  finished('failed', `needs you: ${end.reason}`, deliver, 'warning');
}

const heldBy = (issue: TrackedIssue, select: SelectGitHub) =>
  holdReason(issue, select).catch((error) => `could not be read: ${message(error)}`);

/** A selection from a local copy (#1886): what starts is decided by reading it from GitHub once more. */
const heldLive = (issue: TrackedIssue, live: SelectGitHub): Promise<string | undefined> =>
  live.issue(issue).then(
    (now) => (now?.state === 'open' ? heldBy(now, live) : 'closed'),
    (error) => `could not be read: ${message(error)}`,
  );

/** Reads the selection and starts what may start; what waits is kept with its reason. */
async function startReady(ctx: Context, ledger: Ledger): Promise<void> {
  const issues = await selection(ctx.options.targets, ctx.world.select);
  const open = new Set(issues.map((i) => i.number));
  for (const nr of ledger.waiting.keys()) if (!open.has(nr)) ledger.waiting.delete(nr);
  for (const nr of open) ledger.seen.add(nr);
  for (const issue of issues) {
    const nr = issue.number;
    if (ledger.running.has(nr) || ledger.merged.has(nr) || ledger.needsYou.has(nr)) continue;
    if (ctx.controller.signal.aborted) return;
    const touches = parseTouches(issue.body);
    let { on, taken } = overlapOf(touches, [...ledger.running.keys()], ledger, (p) => {
      return ledger.states.get(p)?.state === 'merging';
    });
    let reason = taken === undefined ? undefined : `touches the files of #${taken}`;
    // a follow-up back from waiting goes on only on its predecessor, merged or approved again
    const prior = ledger.stacked.get(nr);
    if (prior !== undefined && on !== prior) {
      if (ledger.merged.has(prior) && !reason && on === undefined) on = prior;
      else
        reason ??=
          on === undefined
            ? `stacked on #${prior}, which needs you`
            : `touches the files of #${on}`;
    }
    reason ??= await heldBy(issue, ctx.world.select);
    const live = ctx.world.select.live?.();
    if (!reason && live) reason = await heldLive(issue, live);
    if (reason) {
      if (ledger.waiting.get(nr) !== reason) ctx.log(waitLine(nr, reason, ctx.repo), 'dim');
      ledger.waiting.set(nr, reason);
      continue;
    }
    ledger.waiting.delete(nr);
    ledger.touches.set(nr, touches);
    start(ctx, ledger, issue, issues.length, on);
  }
}

/**
 * The overlap rule (ADR 0030): an issue whose `Touches:` share a path with running ones starts stacked `on` an approved
 * one whose stack holds every one it overlaps; otherwise it waits for the first one `taken`.
 */
function overlapOf(
  touches: string[],
  running: number[],
  { touches: of, stacked }: Pick<Ledger, 'touches' | 'stacked'>,
  approved: (nr: number) => boolean,
): { on?: number; taken?: number } {
  const hit = running.filter((r) => overlaps(touches, of.get(r)!));
  const below = (p: number) => {
    const chain: number[] = [];
    for (let q = stacked.get(p); q !== undefined && !chain.includes(q); q = stacked.get(q))
      chain.push(q);
    return chain;
  };
  const on = hit.find((p) => approved(p) && hit.every((r) => r === p || below(p).includes(r)));
  return on === undefined ? { taken: hit[0] } : { on };
}

/** Starts what can start until nothing runs (or, with `--watch`, until the run is stopped). */
async function drive(ctx: Context, ledger: Ledger): Promise<void> {
  const { signal } = ctx.controller;
  const stopped = new Promise<void>((done) =>
    signal.addEventListener('abort', () => done(), { once: true }),
  );
  for (let pass = 0; !signal.aborted; pass++) {
    // set before the read: an approval while it runs is not missed
    const woken = new Promise<void>((done) => (ledger.wake = done));
    try {
      await startReady(ctx, ledger);
    } catch (error) {
      // the first read decides the run; a later one is read again after the next end or minute
      if (pass === 0 && error instanceof SelectionError) throw error;
      ctx.log(`the selection could not be read: ${message(error)}`, 'bad');
      if (ledger.running.size === 0 && !ctx.options.watch) {
        ledger.failed ??= `the selection could not be read: ${message(error)}`;
        break;
      }
    }
    if (ledger.running.size === 0 && !ctx.options.watch) break;
    await Promise.race([
      woken,
      ...ledger.running.values(),
      ...(ctx.options.watch ? [ctx.world.clock.sleep(WATCH_MS).catch(() => undefined)] : []),
      stopped,
    ]);
  }
  await Promise.allSettled(ledger.running.values());
}

/** The last lines: merged, needs you with the reason, waiting with the blocker. */
export function summary(ledger: Pick<Ledger, 'merged' | 'needsYou' | 'waiting'>): string[] {
  const list = (title: string, entries: Map<number, string>) => [
    `${title}: ${entries.size === 0 ? 'none' : entries.size}`,
    ...[...entries].sort(([a], [b]) => a - b).map(([nr, text]) => `  #${nr} ${text}`),
  ];
  return [
    ...list('merged', ledger.merged),
    ...list('needs you', ledger.needsYou),
    ...list('waiting', ledger.waiting),
  ];
}

/** The five most expensive routes of the run (the most calls GitHub did not answer 304), and its GraphQL queries with their points (#1835). */
export function routeSummary({ byRoute, byToken }: GhCounts): string[] {
  const tokens = Object.entries(byToken).map(([token, c]) => `${token} ${c.calls}`);
  const cost = (c: (typeof byRoute)[string]) => c.calls - c.notModified;
  const top = Object.entries(byRoute).sort(
    ([, a], [, b]) => cost(b) - cost(a) || b.calls - a.calls,
  );
  const graphql = top.filter(([route]) => route.startsWith('graphql:'));
  const sum = (key: 'calls' | 'points') => graphql.reduce((n, [, c]) => n + (c[key] ?? 0), 0);
  const lines = top.slice(0, 5).map(([route, c]) => {
    const points = c.points ? `, ${c.points} points` : '';
    return `  ${route}: ${c.calls} calls, ${c.notModified} not modified, ${c.limitWaits} waits${points}`;
  });
  const total = `graphql: ${sum('calls')} calls, ${sum('points')} points`;
  return [`gh calls per token: ${tokens.join(', ') || 'none'}`, total, 'top gh routes:', ...lines];
}

/** The exit code of a run that was not stopped by a signal. */
export function exitOf(ledger: Pick<Ledger, 'failed' | 'needsYou' | 'waiting'>): number {
  if (ledger.failed) return EXIT.failed;
  return ledger.needsYou.size + ledger.waiting.size > 0 ? EXIT.needsYou : EXIT.done;
}

/**
 * `--dry-run`: each selected issue with `start` or why it waits; nothing starts. An issue that overlaps earlier ones
 * that would start says where it would stack once they are approved (ADR 0030).
 */
async function dryRun(options: Options, select: SelectGitHub, print: (line: string) => void) {
  const would = {
    touches: new Map<number, string[]>(),
    stacked: new Map<number, number>(),
  };
  for (const issue of await selection(options.targets, select)) {
    const touches = parseTouches(issue.body);
    const { on, taken } = overlapOf(touches, [...would.touches.keys()], would, () => true);
    const reason =
      taken === undefined ? await heldBy(issue, select) : `touches the files of #${taken}`;
    if (!reason) would.touches.set(issue.number, touches);
    if (!reason && on !== undefined) would.stacked.set(issue.number, on);
    const what = reason
      ? `waits: ${reason}`
      : on === undefined
        ? 'start'
        : `start stacked on #${on}`;
    print(`#${issue.number} ${what}  ${issue.title}`);
  }
}

const gitRoot = (cwd: string): string | undefined => {
  try {
    const options = { cwd, encoding: 'utf8', stdio: 'pipe' } as const;
    return execFileSync('git', ['rev-parse', '--show-toplevel'], options).trim();
  } catch {
    return undefined;
  }
};

/** The token of the GitHub App for the reads (#1825); the run says in one line whether it reads with it. */
async function appOf(repo: string, log: (text: string) => void): Promise<AppReads | undefined> {
  const key = appKeyOf(process.env, readMachineConfig()?.app);
  const apiUrl = process.env.DELIVER_APP_API_URL || undefined;
  const reads = key && appReads(() => mintReadToken(key, repo, { apiUrl }), Date.now, log);
  if (!key) log('gh: no GitHub App is set up (DELIVER_APP_ID): reads with the login');
  if (!(await reads?.token())) return undefined;
  log(`gh: reads ${repo} with the installation token of the GitHub App ${key!.appId}`);
  return reads;
}

/**
 * The world of the run: GitHub over `gh` and the worktrees of `root`; `DELIVER_LOOP_FAKES` names a test module. Both
 * GitHubs share `budget` (quota and counts); their waits for a quota end when the run is stopped.
 */
async function worldOf(
  repo: string,
  root: string,
  tally: GhTally,
  signal: AbortSignal,
  dryRun: boolean,
  trusted: string[],
): Promise<World> {
  const { budget } = tally;
  const app = await appOf(repo, tally.log);
  const fakes = process.env.DELIVER_LOOP_FAKES;
  if (fakes) {
    const real = (p: string) => realpathSync(path.resolve(p));
    if (!path.relative(real(root), real(fakes)).startsWith('..'))
      throw new SelectionError('DELIVER_LOOP_FAKES must not be inside the repository');
    const module = (await import(pathToFileURL(fakes).href)) as {
      create(input: { repo: string; root: string; budget: GhBudget }): World;
    };
    return module.create({ repo, root, budget });
  }
  const clock = stoppable(realClock, signal);
  const gh = {
    repo,
    budget,
    app,
    sleep: (ms: number) => clock.sleep(ms),
    now: () => clock.now(),
    log: (text: string) => tally.log(text),
  };
  return {
    issues: createGitHub(gh),
    // the lines of a dry run are the same with and without pinax: its notes go to stderr
    select: await createSelect(
      { ...gh, ...(dryRun && { log: (text) => console.error(text) }) },
      undefined,
      trusted,
    ),
    worktrees: issueWorktrees(root, (text) => tally.log(text)),
  };
}

/** Runs the command line; returns the exit code. */
export async function main(
  argv: string[],
  print = (line: string) => console.log(line),
): Promise<number> {
  const fail = (text: string) => {
    console.error(`${text}\n${USAGE}`);
    return EXIT.usage;
  };
  let options: Options;
  let root: string | undefined;
  let layers: ConfigLayer[];
  let sessions: number;
  let trusted: string[];
  let configuredBase: string | undefined;
  try {
    options = parseCommandLine(argv);
    root = gitRoot(process.cwd());
    if (!root) return fail('the loop runs in a checkout of the repository');
    // only `deliver.base` and `models` are read; every other key below `deliver` is ignored
    configuredBase = readConfiguredBase(root);
    layers = readLayers(root);
    for (const role of ['implement', 'review'] as const) resolveModel({ role, layers });
    const machine = readMachineConfig();
    sessions = machineSessions(machine);
    trusted = trustedRepos(machine);
  } catch (error) {
    return fail(message(error));
  }
  const repo = repositorySlug(root);
  const controller = new AbortController();
  const gh = ghTally();
  let world: World;
  let base: string;
  try {
    world = await worldOf(repo, root, gh, controller.signal, options.dryRun, trusted);
    base = await resolveBase(options.base, configuredBase, world.select);
    if (options.dryRun) {
      print(`base: ${base}`);
      await dryRun(options, world.select, print);
      return EXIT.done;
    }
  } catch (error) {
    if (error instanceof SelectionError) return fail(error.message);
    console.error(message(error));
    return EXIT.failed;
  }
  return run({
    options,
    root,
    repo,
    world,
    base,
    layers,
    sessions,
    print,
    controller,
    gh,
  });
}

async function run(input: {
  options: Options;
  root: string;
  repo: string;
  world: World;
  base: string;
  layers: ConfigLayer[];
  sessions: number;
  print: (line: string) => void;
  controller: AbortController;
  gh: GhTally;
}): Promise<number> {
  const { options, root, repo, world, base, layers, sessions, print, controller, gh } = input;
  let signalled = false;
  const onSignal = () => {
    // a second signal ends the process; the first one has ended the sessions' process groups already
    if (signalled) process.exit(EXIT.stopped);
    signalled = true;
    controller.abort();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const id = uuid7();
  const runDir = path.join(repositoryRuns(root), id);
  mkdirSync(runDir, { recursive: true });
  const eventDir = eventsDirectory();
  if (eventDir) pruneRuns(eventDir, repo, root);
  const emit = openEvents(eventDir, id);
  const out = createConsole({
    print,
    colour: colourOn(process.stdout, process.env),
    logFile: path.join(runDir, 'loop.log'),
    width: process.stdout.columns ?? 80,
  });
  const log: Console['log'] = (text, tone) => out.log(text, tone);
  gh.log = (text) => log(text, 'warn');
  let tail: Promise<unknown> = Promise.resolve();
  const dir = slotsDirectory() ?? path.join(runDir, 'slots');
  const ctx: Context = {
    options,
    root,
    base,
    repo,
    world: {
      ...world,
      clock: stoppable(world.clock ?? realClock, controller.signal),
    },
    runDir,
    emit,
    log,
    out,
    slots: new MachineSlots(dir, sessions),
    layers,
    controller,
    gh,
    oneMerge(fn) {
      const next = tail.then(fn);
      tail = next.catch(() => undefined);
      return next;
    },
  };
  const ledger: Ledger = {
    seen: new Set(),
    started: 0,
    running: new Map(),
    touches: new Map(),
    merged: new Map(),
    needsYou: new Map(),
    waiting: new Map(),
    states: new Map(),
    stacked: new Map(),
    holds: new Map(),
    drops: new Map(),
    wake: () => {},
    noResults: 0,
  };
  emit('run.started', {
    profiles: [PROFILE],
    origin: runOrigin(root),
    host: {
      'jsonl-file.pid': String(process.pid),
      ...(process.env.POIMEN_TERMINAL_ID && {
        'poimen.terminal': process.env.POIMEN_TERMINAL_ID,
      }),
    },
    agent: {
      harness: DEFAULT_HARNESS.name,
      model: modelOf(layers, 'implement', 'standard').model,
    },
    subject: {
      kind: 'github.repository',
      id: repo,
      title: repo,
      url: `https://github.com/${repo}`,
    },
  });
  log(`run ${id} into ${base}: up to ${sessions} sessions on this machine, one merge at a time`);
  try {
    await drive(ctx, ledger);
  } catch (error) {
    ledger.failed ??= message(error);
    controller.abort();
    await Promise.allSettled(ledger.running.values());
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  const code = signalled ? EXIT.stopped : exitOf(ledger);
  const outcome =
    code === EXIT.stopped ? 'cancelled' : code === EXIT.failed ? 'failed' : 'succeeded';
  const text = ledger.failed ?? (signalled ? 'stopped' : `exit ${code}`);
  const tone = code === EXIT.done ? 'success' : code === EXIT.stopped ? 'neutral' : 'warning';
  emit('run.finished', { outcome, text, deliver: { gh: gh.total } }, tone);
  if (ledger.failed) out.say(`failed: ${ledger.failed}`, 'bad');
  if (signalled) out.say('stopped', 'warn');
  for (const line of [...routeSummary(gh.total), ...summary(ledger)]) out.say(line);
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(message(error));
      process.exit(EXIT.failed);
    },
  );
}
