#!/usr/bin/env node
// The command line of the new loop (#1771, ADR 0029):
//
//   deliver-loop <issue|feature|milestone>... [--base <branch>] [--watch] [--dry-run]
//
// `scripts/deliver-loop.mts` starts it (#1772); it runs as `node scripts/loop/main.mts` too.
// It selects the issues (`select.mts`), starts every one that may start with `deliverIssue` (`issue.mts`) and reports
// what it does as agent-events (profile `deliver@3`). The one limit is `sessions` of the machine config (default 4),
// shared by all loops of the machine: a slot is held while a session runs, never while an issue waits for its checks
// or the merge. Merges into the base happen one at a time. An issue that needed the owner is not started again in
// this run. Three sessions in a row that end without a result end the run. Without `--watch` the run ends when
// nothing runs and nothing can start; with it, the selection is read again every minute until the run is stopped.
//
// Exit: 0 everything merged, 2 something needs the owner or waits, 1 failed, 64 wrong arguments, 130 stopped.
// Events are a report: no decision reads one, and a failed write stops nothing. Each `task.finished` carries the
// `gh` calls of its issue (`deliver.gh`), `run.finished` those of the run (#1792).
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { eventsDirectory, pruneRuns, runOrigin } from '../event-dir.mts';
import { type Emit, openEvents, uuid7 } from '../events.mts';
import { readMachineConfig } from '../machine-config.mts';
import { MachineSlots, slotsDirectory } from '../machine-slots.mts';
import { readConfiguredBase } from '../project-config.mts';
import { type ConfigLayer, readLayers, resolveModel, type Tier } from '../resolve-model.mts';
import { repositoryRuns, repositorySlug } from '../state-dir.mts';
import {
  createGitHub,
  type GhBudget,
  type GhCounts,
  ghBudget,
  type IssueGitHub,
  noCounts,
} from './github.mts';
import { DEFAULT_HARNESS } from './harness/index.mts';
import {
  type Clock,
  deliverIssue,
  HANDOVER_LABEL,
  handoverMarker,
  type IssueEnd,
  type RunSession,
} from './issue.mts';
import {
  createSelectGitHub,
  holdReason,
  parseTargets,
  resolveBase,
  type SelectGitHub,
  SelectionError,
  selection,
  type Target,
} from './select.mts';
import {
  colourOn,
  type Console,
  createConsole,
  resultLine,
  type Tone,
  waitLine,
} from './output.mts';
import { runSession } from './session.mts';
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
  merged: Map<number, string>;
  needsYou: Map<number, string>;
  waiting: Map<number, string>;
  noResults: number;
  failed?: string;
};

type Context = {
  options: Options;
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
  const budget = ghBudget((kind) => {
    total[kind]++;
    const own = issue.getStore();
    if (own) own[kind]++;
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

/**
 * The clock of a real run. Its timer keeps the process alive: while every issue waits for its checks and no session
 * runs, it is the only thing that does, and an unref'd one let the run end silently with exit 0 (#1772). A stop ends
 * the process through `process.exit`, so a pending timer holds nothing up.
 */
export const realClock: Clock = {
  now: Date.now,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
};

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
  return new Proxy(github, {
    get(target, prop, receiver) {
      if (prop === 'merge') return merge;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Starts one issue; its end goes into the ledger. An error ends this issue as needs you, the others go on. */
function start(
  ctx: Context,
  ledger: Ledger,
  issue: { number: number; title: string; url: string },
  open: number,
) {
  const nr = issue.number;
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
  ctx.log(`#${nr} start: ${issue.title} (${open} open)`, 'bold');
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
    })
      .catch(async (error): Promise<IssueEnd | 'stopped'> => {
        if (ctx.controller.signal.aborted) return 'stopped';
        return {
          end: 'needs you',
          reason: await errorEnd(ctx, nr, message(error)),
        };
      })
      .then((end) => finish(ctx, ledger, nr, end, counts))
      .finally(() => ledger.running.delete(nr)),
  );
  ledger.running.set(nr, work);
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
  if (end === 'stopped') {
    ctx.emit('task.finished', {
      task: task(nr),
      outcome: 'cancelled',
      text: 'stopped',
      deliver: { gh },
    });
    return;
  }
  if (end.end === 'merged') {
    ledger.merged.set(nr, `pull request #${end.pull}`);
    ctx.emit(
      'task.finished',
      {
        task: task(nr),
        outcome: 'succeeded',
        text: `merged #${end.pull}`,
        deliver: { end: 'merged', pull: end.pull, gh },
      },
      'success',
    );
    ctx.emit('progress', {
      done: ledger.merged.size,
      total: ledger.seen.size,
      label: 'issues',
    });
    return;
  }
  ledger.needsYou.set(nr, end.reason);
  ctx.emit(
    'attention',
    {
      id: `needs-you-${nr}`,
      reason: 'deliver.needs-you',
      text: `#${nr} needs you: ${end.reason}`.slice(0, 1000),
      needsYou: true,
    },
    'warning',
  );
  ctx.emit(
    'task.finished',
    {
      task: task(nr),
      outcome: 'failed',
      text: `needs you: ${end.reason}`.slice(0, 1000),
      deliver: { end: 'needs you', reason: end.reason.slice(0, 1000), gh },
    },
    'warning',
  );
}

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
    let reason: string | undefined;
    try {
      reason = await holdReason(issue, ctx.world.select);
    } catch (error) {
      reason = `could not be read: ${message(error)}`;
    }
    if (reason) {
      if (ledger.waiting.get(nr) !== reason) ctx.log(waitLine(nr, reason, ctx.repo), 'dim');
      ledger.waiting.set(nr, reason);
      continue;
    }
    ledger.waiting.delete(nr);
    start(ctx, ledger, issue, issues.length);
  }
}

/** Starts what can start until nothing runs (or, with `--watch`, until the run is stopped). */
async function drive(ctx: Context, ledger: Ledger): Promise<void> {
  const { signal } = ctx.controller;
  const stopped = new Promise<void>((done) =>
    signal.addEventListener('abort', () => done(), { once: true }),
  );
  for (let pass = 0; !signal.aborted; pass++) {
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

/** The exit code of a run that was not stopped by a signal. */
export function exitOf(ledger: Pick<Ledger, 'failed' | 'needsYou' | 'waiting'>): number {
  if (ledger.failed) return EXIT.failed;
  return ledger.needsYou.size + ledger.waiting.size > 0 ? EXIT.needsYou : EXIT.done;
}

/** `--dry-run`: each selected issue with `start` or why it waits; nothing starts. */
async function dryRun(options: Options, select: SelectGitHub, print: (line: string) => void) {
  for (const issue of await selection(options.targets, select)) {
    let reason: string | undefined;
    try {
      reason = await holdReason(issue, select);
    } catch (error) {
      reason = `could not be read: ${message(error)}`;
    }
    print(`#${issue.number} ${reason ? `waits: ${reason}` : 'start'}  ${issue.title}`);
  }
}

const gitRoot = (cwd: string): string | undefined => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
};

/**
 * The world of the run: GitHub over `gh` and the worktrees of `root`; `DELIVER_LOOP_FAKES` names a test module. Both
 * GitHubs share `budget` (quota and counts); their waits for a quota end when the run is stopped.
 */
async function worldOf(
  repo: string,
  root: string,
  tally: GhTally,
  signal: AbortSignal,
): Promise<World> {
  const { budget } = tally;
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
    sleep: (ms: number) => clock.sleep(ms),
    now: () => clock.now(),
    log: (text: string) => tally.log(text),
  };
  return {
    issues: createGitHub(gh),
    select: createSelectGitHub(gh),
    worktrees: issueWorktrees(root),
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
  let configuredBase: string | undefined;
  try {
    options = parseCommandLine(argv);
    root = gitRoot(process.cwd());
    if (!root) return fail('the loop runs in a checkout of the repository');
    // only `deliver.base` and `models` are read; every other key below `deliver` is ignored
    configuredBase = readConfiguredBase(root);
    layers = readLayers(root);
    for (const role of ['implement', 'review'] as const) resolveModel({ role, layers });
    sessions = machineSessions(readMachineConfig());
  } catch (error) {
    return fail(message(error));
  }
  const repo = repositorySlug(root);
  const controller = new AbortController();
  const gh = ghTally();
  let world: World;
  let base: string;
  try {
    world = await worldOf(repo, root, gh, controller.signal);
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
    merged: new Map(),
    needsYou: new Map(),
    waiting: new Map(),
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
  emit(
    'run.finished',
    {
      outcome,
      text: ledger.failed ?? (signalled ? 'stopped' : `exit ${code}`),
      deliver: { gh: gh.total },
    },
    code === EXIT.done ? 'success' : code === EXIT.stopped ? 'neutral' : 'warning',
  );
  if (ledger.failed) out.say(`failed: ${ledger.failed}`, 'bad');
  if (signalled) out.say('stopped', 'warn');
  for (const line of summary(ledger)) out.say(line);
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
