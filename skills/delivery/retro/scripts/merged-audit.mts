// Checks after the fact that a merge of the loop had its approval: every merged pull request of a milestone or a time
// span, one JSON row each, with a `problem` for one the loop merged (a succeeded `merge` step in the events of its run,
// profile `deliver@3`) without an approving review verdict for the merged head. Read-only; titles are data.
//   node merged-audit.mts --milestone M016
//   node merged-audit.mts --since 2026-12-01 [--until 2026-12-11]
//   --run <id|file> …  these runs only (repeatable; default: every run of this repository)
//   --events <dir>     the agent-events of the runs (default: `AGENT_EVENTS_DIR`, else per user)
import path from 'node:path';
import { parseArgs } from 'node:util';
import { eventsDirectory, runOrigin } from '../../deliver/scripts/event-dir.mts';
import { clean, findMilestone, gh } from './escaped.mts';
import { type Run, findRun, issuesOf, listRuns } from './run-numbers.mts';

const LIMIT = 1000;

type Listed = {
  number: number;
  url: string;
  title: string;
  headRefName: string;
  headRefOid: string;
  body: string | null;
  mergedAt: string;
  milestone: { title: string } | null;
};

const fail = (message: string): never => {
  console.error(`merged-audit: ${message}`);
  process.exit(1);
};

const options = () => {
  try {
    return parseArgs({
      options: {
        milestone: { type: 'string' },
        since: { type: 'string' },
        until: { type: 'string' },
        run: { type: 'string', multiple: true },
        events: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message.split('\n')[0] as string);
  }
};

/** The time of `--since` or `--until`; a day alone as `--until` includes the whole day. */
function time(name: string, value: string | undefined, endOfDay: boolean): number | undefined {
  if (value === undefined) return undefined;
  const day = /^\d{4}-\d\d-\d\d$/.test(value);
  const at = Date.parse(day && endOfDay ? `${value}T23:59:59.999Z` : value);
  return Number.isNaN(at) ? fail(`--${name} takes a date: --${name} 2026-12-01`) : at;
}

type Merge = {
  issue: number;
  run: string;
  /** The heads the reviews of the run approved, oldest first; `null`: the events do not name the commit. */
  approved: (string | null)[];
};

/** The pull requests (by URL) the loop merged itself, with the approvals of the run that merged them. */
function loopMerges(runs: Run[]): Map<string, Merge> {
  const merged = new Map<string, Merge>();
  for (const run of runs) {
    for (const issue of issuesOf(run)) {
      if (!issue.pr || !issue.mergedByLoop) continue;
      merged.set(issue.pr, {
        issue: issue.issue,
        run: run.run,
        approved: issue.reviews.filter((r) => r.verdict === 'approve').map((r) => r.head),
      });
    }
  }
  return merged;
}

function problemOf(pull: Listed, merge: Merge | undefined): string | null {
  if (!merge || merge.approved.includes(pull.headRefOid)) return null;
  // a run from before the events named the commit of a verdict: nothing to compare
  if (merge.approved.includes(null)) return null;
  return 'no approving verdict for the merged head';
}

const opt = options();
if ((opt.milestone === undefined) === (opt.since === undefined))
  fail('pass either --milestone <M> or --since <date>');
if (opt.until !== undefined && opt.since === undefined) fail('--until needs --since');
const since = time('since', opt.since, false);
const until = time('until', opt.until, true);

function audit() {
  const eventsDir = opt.events ? path.resolve(opt.events) : eventsDirectory();
  const runs = opt.run
    ? opt.run.map((value) => findRun(value, eventsDir) ?? fail(`no deliver@3 run ${value}`))
    : listRuns(eventsDir, runOrigin().repo ?? fail('not in a git repository: pass --run'));
  const loop = loopMerges(runs);
  const milestone =
    opt.milestone === undefined
      ? undefined
      : (findMilestone(opt.milestone) ?? fail(`no milestone "${opt.milestone}"`));
  const listed = gh<Listed[]>(
    'pr',
    'list',
    '--state',
    'merged',
    '--limit',
    String(LIMIT),
    '--json',
    'number,url,title,headRefName,headRefOid,body,mergedAt,milestone',
  );
  const wanted = (pull: Listed): boolean => {
    if (milestone)
      return (
        pull.milestone?.title === milestone.title ||
        milestone.issues.some(
          (nr) =>
            new RegExp(`^[a-z]+/${nr}-`).test(pull.headRefName) ||
            new RegExp(
              `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s*:?\\s+#${nr}(?!\\d)`,
              'i',
            ).test(pull.body ?? ''),
        )
      );
    const at = Date.parse(pull.mergedAt);
    return at >= since! && (until === undefined || at <= until);
  };

  return {
    ...(milestone ? { milestone: milestone.title } : { since: opt.since, until: opt.until }),
    pulls: listed
      .filter(wanted)
      .sort((a, b) => a.number - b.number)
      .map((pull) => {
        const merge = loop.get(pull.url);
        return {
          number: pull.number,
          url: pull.url,
          title: clean(pull.title),
          issue: merge?.issue ?? null,
          run: merge?.run ?? null,
          mergedAt: pull.mergedAt,
          head: pull.headRefOid,
          approvedHead: merge?.approved.at(-1) ?? null,
          loop: merge !== undefined,
          problem: problemOf(pull, merge),
        };
      }),
    // the list holds the newest merged pull requests only
    truncated: listed.length >= LIMIT,
  };
}

// a `gh` call that cannot be answered ends the script: no row is guessed
try {
  console.log(JSON.stringify(audit(), null, 2));
} catch (error) {
  const { stderr, message } = error as Error & { stderr?: string };
  fail((stderr || message).trim().split('\n')[0] as string);
}
