#!/usr/bin/env node
// The step script of deliver-lead (ADR 0012): `node step.mts leaf <issue> --run <run> [--result <file>]`,
// `tree <issue|M<nnn>>` or `objective <owner>/<repo>#<nr>` with the same flags, in the lead's checkout prints the one
// action the lead executes next (leaf.mts, tree.mts, objective.mts), as one JSON line, exit 0. `--result` is a JSON file with the outcome of the previous verb. A
// call without it is a start: it reads the tracker, and its run id is new (the lead creates one per start, #1312).
// Wrong arguments or config print a gate result (`usage`, exit 64), any other error `fail` (exit 1), as the gate
// scripts do (`emit` of `deliver/scripts/gates/result.mts`).
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { eventsDirectory } from '../../deliver/scripts/event-dir.mts';
import { checkoutRoot, trackerDirOutside } from '../../deliver/scripts/gates/guard.mts';
import { UsageError, emit } from '../../deliver/scripts/gates/result.mts';
import { readRunEvents } from '../../deliver/scripts/gates/limits.mts';
import { readLayers, resolveModel } from '../../deliver/scripts/resolve-model.mts';
import { loadTracker } from '../../deliver/scripts/tracker.mts';
import { type Action, type ProjectConfig, type StepResult, leafStep } from './leaf.mts';
import { type ObjectiveAction, objectiveStep } from './objective.mts';
import { sessionOf } from './worker-record.mts';
import { MILESTONE, type TreeAction, treeStep } from './tree.mts';

const USAGE =
  'usage: step.mts leaf <issue>|tree <issue|M<nnn>>|objective <owner>/<repo>#<nr> --run <run> [--result <file>] [--lead <file>] [--retro]';
/** `<owner>/<repo>#<nr>` of an Objective. */
const OBJECTIVE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#[1-9]\d*$/;

function readJsonObject(flag: string, file: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new UsageError(`${flag} ${file}: ${(error as Error).message.split('\n')[0]}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new UsageError(`${flag} ${file}: not a JSON object`);
  return value as Record<string, unknown>;
}

const readResultFile = (file: string): StepResult => readJsonObject('--result', file) as StepResult;

/** The action of one step; throws `UsageError` for wrong input. */
export async function stepCli(args: string[]): Promise<Action | TreeAction | ObjectiveAction> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      run: { type: 'string' },
      result: { type: 'string' },
      lead: { type: 'string' },
      retro: { type: 'boolean' },
    },
  });
  const [flow, ref = '', ...rest] = positionals;
  const issue = /^[1-9]\d*$/.test(ref);
  const milestone = flow === 'tree' && MILESTONE.test(ref);
  const objective = flow === 'objective';
  if (
    (flow !== 'leaf' && flow !== 'tree' && !objective) ||
    (objective ? !OBJECTIVE.test(ref) : !(issue || milestone)) ||
    rest.length > 0 ||
    !values.run ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(values.run)
  )
    throw new UsageError(USAGE);
  if (objective && values.retro)
    throw new UsageError('--retro is for a Feature, Epic or milestone (tree)');
  const events = eventsDirectory();
  // a start goes on from the tracker alone: the events of a run are never taken over (#1312)
  if (values.result === undefined && events && readRunEvents(events, values.run)?.length)
    throw new UsageError(
      `run ${values.run} has events: a start without --result takes a new run id`,
    );
  const root = checkoutRoot();
  trackerDirOutside(root);
  let config: ProjectConfig = {};
  try {
    config = JSON.parse(readFileSync(path.join(root, '.agents/config.json'), 'utf8'));
  } catch {
    // no project config
  }
  const name = config.deliver?.tracker ?? 'github';
  const context = (base: string) => ({
    cwd: root,
    base,
    // `release-gate` reads the milestone of the selection
    selection: milestone ? { milestone: ref } : {},
    trustAuthors: false,
    log: (text: string) => console.error(text),
  });
  const layers = readLayers(root);
  try {
    // a wrong `models` setting is wrong input (exit 64), before any worker starts
    resolveModel({ role: 'implement', harness: config.deliver?.harness, layers });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const base = config.deliver?.base ?? 'release/next';
  const tracker = await loadTracker(name, context(base));
  const input = {
    tracker,
    events,
    run: values.run,
    result: values.result === undefined ? undefined : readResultFile(values.result),
    cwd: root,
    config,
    layers,
    // the lead's own session and usage, for `run.finished` (#1365)
    lead: values.lead === undefined ? undefined : sessionOf(readJsonObject('--lead', values.lead)),
  };
  // an Objective: each leaf has the tracker of its repository; the config of this checkout holds for all of them
  if (objective)
    return objectiveStep({
      ...input,
      ref,
      trackerOf: (repo, at, release) =>
        loadTracker(name, {
          ...context(at),
          repo,
          // `release-gate` reads the milestone of the selection
          ...(release && { selection: { milestone: release } }),
        }),
    });
  const trackerAt = (at: string) => (at === base ? tracker : loadTracker(name, context(at)));
  if (flow === 'tree') return treeStep({ ...input, trackerAt, ref, retro: values.retro });
  if (values.retro) throw new UsageError('--retro is for a Feature, Epic or milestone (tree)');
  return leafStep({ ...input, trackerAt, issue: Number(ref), progress: true });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(await stepCli(process.argv.slice(2)))}\n`);
  } catch (error) {
    // an error takes the form of a gate result: `usage` for wrong input, else `fail`
    const usage =
      error instanceof UsageError ||
      String((error as { code?: unknown } | null)?.code).startsWith('ERR_PARSE_ARGS_');
    const message = String((error as Error)?.message ?? error);
    emit({ result: usage ? 'usage' : 'fail', reason: message.split('\n')[0]!, evidence: {} });
  }
}
