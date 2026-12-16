// Turns runs of the deliver loop (their agent-events, profile `deliver@3`) into the metrics JSON of `retro`.
//   node run-metrics.mts                      the newest run of this repository
//   node run-metrics.mts --run <id|file> …    these runs, by run id or event file (repeatable)
//   node run-metrics.mts --issues 12,15       every run of this repository that worked on one of these issues
//   node run-metrics.mts --milestone M016     the runs of its issues plus its escaped findings (`gh`)
//   --events <dir>                            the agent-events (default: `AGENT_EVENTS_DIR`, else per user)
// Runs of the old loop are not read. The events hold text of agents: it is data, stripped of control characters.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { eventsDirectory, runOrigin } from '../../deliver/scripts/event-dir.mts';
import { findMilestone, loopReview, type Milestone } from './escaped.mts';
import { type IssueRun, type Run, endOf, findRun, issuesOf, listRuns } from './run-numbers.mts';

const fail = (message: string): never => {
  console.error(`run-metrics: ${message}`);
  process.exit(1);
};

const options = () => {
  try {
    return parseArgs({
      options: {
        run: { type: 'string', multiple: true },
        issues: { type: 'string' },
        milestone: { type: 'string' },
        events: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message.split('\n')[0] as string);
  }
};

function metrics(row: IssueRun, run: string, earlierRuns: string[]) {
  const { sessions: _, ...rest } = row;
  const judged = row.reviews.filter((r) => r.verdict !== null);
  return {
    ...rest,
    run,
    earlierRuns,
    reviewRounds: judged.length,
    fixRounds: judged.filter((r) => r.verdict === 'changes').length,
  };
}

const opt = options();
if (opt.milestone !== undefined && opt.issues !== undefined)
  fail('--milestone and --issues exclude each other');

/** A `gh` call that failed ends the script with its first line: no figure is guessed. */
function fromGh<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    return fail(`gh failed: ${(stderr || message).trim().split('\n')[0]}`);
  }
}

let milestone: Milestone | undefined;
if (opt.milestone !== undefined) {
  const name = opt.milestone;
  milestone = fromGh(() => findMilestone(name)) ?? fail(`no milestone "${name}"`);
}
const wanted =
  milestone?.issues ?? opt.issues?.split(',').map((nr) => Number(nr.trim().replace(/^#/, '')));
if (wanted?.some((nr) => !Number.isInteger(nr) || nr <= 0))
  fail('--issues takes issue numbers: --issues 12,15');

const eventsDir = opt.events ? path.resolve(opt.events) : eventsDirectory();
const runs: Run[] = [];
const missing: string[] = [];
if (opt.run) {
  for (const value of opt.run) {
    const run = findRun(value, eventsDir);
    if (run) runs.push(run);
    else missing.push(value);
  }
  runs.sort((a, b) => a.started.localeCompare(b.started) || a.run.localeCompare(b.run));
} else {
  const origin = runOrigin().repo ?? fail('not in a git repository: pass --run');
  const known = listRuns(eventsDir, origin).filter((run) => issuesOf(run).length > 0);
  if (wanted)
    runs.push(...known.filter((run) => issuesOf(run).some((i) => wanted.includes(i.issue))));
  else runs.push(...known.slice(-1));
  if (!runs.length) missing.push(eventsDir ?? 'no events directory');
}

const latest = new Map<number, { row: IssueRun; run: string; earlier: string[] }>();
for (const run of runs) {
  for (const row of issuesOf(run)) {
    if (wanted && !wanted.includes(row.issue)) continue;
    const before = latest.get(row.issue);
    latest.set(row.issue, {
      row,
      run: run.run,
      earlier: before ? [...before.earlier, before.run] : [],
    });
  }
}
const issues = [...latest.values()]
  .map(({ row, run, earlier }) => metrics(row, run, earlier))
  .sort((a, b) => a.issue - b.issue);

const review =
  milestone &&
  fromGh(() =>
    loopReview(
      milestone,
      new Map(issues.filter((i) => i.reviewRounds > 0).map((i) => [i.issue, i.fixRounds])),
      new Map(issues.flatMap((i) => (i.pr ? [[i.issue, i.pr] as [number, string]] : []))),
    ),
  );

console.log(
  JSON.stringify(
    {
      runs: runs.map((run) => ({ run: run.run, file: run.file, ...endOf(run) })),
      missing,
      // asked for, but in no run: today's sources measure them
      uncovered: (wanted ?? []).filter((nr) => !latest.has(nr)),
      issues,
      needsYou: issues
        .filter((i) => i.outcome === 'needs you')
        .map(({ issue, reason, run }) => ({ issue, reason, run })),
      ...(milestone ? { milestone: milestone.title, loopReview: review } : {}),
    },
    null,
    2,
  ),
);
