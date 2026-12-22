#!/usr/bin/env node
// The run report of a deliver run (profile `deliver@3`): `report.md` next to the events of the run, with a Mermaid flow
// per issue (worker sessions with their cause, reviews with their verdict, then merged or needs you), a table per issue
// and the reasons an issue needs a person. It is rendered from the events of the run alone (no network), so it renders
// an old run again. What the events do not carry is `n/a`. It is written to `<events>/<run>/report.md`; the retention
// of run files only deletes `*.jsonl`, so the folder stays.
//   node run-report.mts --run <run id|event file> [--events <dir>]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { eventsDirectory } from '../../deliver/scripts/event-dir.mts';
import { type IssueRun, type Run, endOf, findRun, issuesOf } from './run-numbers.mts';

/** Text for Mermaid labels and table cells: no quote, markup or cell border left in it. */
export const clean = (text: string): string =>
  text
    .replace(/["<>`|\\@]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const minutes = (seconds: number | null): string =>
  seconds === null ? 'n/a' : `${Math.round(seconds / 6) / 10} min`;

function flowOf(issue: IssueRun): string {
  const lines = ['flowchart LR'];
  const ids = issue.sessions.map((session, i) => {
    const what =
      session.kind === 'work'
        ? `work ${session.n}: ${session.cause ?? 'n/a'}`
        : `review ${session.n}: ${session.verdict ?? session.outcome ?? 'n/a'}`;
    const label = [clean(what), clean(`${session.model ?? 'n/a'} · ${minutes(session.seconds)}`)];
    lines.push(`  n${i}["${label.join('<br/>')}"]`);
    return `n${i}`;
  });
  if (issue.outcome !== 'open') {
    ids.push('fin');
    lines.push(issue.outcome === 'merged' ? '  fin(("merged"))' : `  fin{{"${issue.outcome}"}}`);
  }
  if (ids.length > 1) lines.push(`  ${ids.join(' --> ')}`);
  return lines.join('\n');
}

const row = (cells: string[]): string => `| ${cells.join(' | ')} |`;

/** The report of a run, from its events. */
export function renderReport(run: Run): string {
  const issues = issuesOf(run);
  const end = endOf(run);
  const out: string[] = [`# Run report ${clean(run.run)}`, ''];
  if (end.outcome)
    out.push(`Outcome: ${clean(end.outcome)}${end.text ? `: ${clean(end.text)}` : ''}`, '');
  if (!issues.length) out.push('_No issue in this run._', '');
  for (const issue of issues) {
    out.push(`## #${issue.issue}${issue.title ? ` ${clean(issue.title)}` : ''}`, '');
    if (issue.sessions.length) out.push('```mermaid', flowOf(issue), '```', '');
    else out.push('_No session in this run._', '');
  }
  out.push(
    '## Issues',
    '',
    row(['Issue', 'Outcome', 'Worker sessions', 'Reviews', 'Time']),
    row([':--', ':--', ':--', ':--', '--:']),
    ...issues.map((i) =>
      row([
        `#${i.issue}`,
        i.outcome,
        i.workers.length
          ? `${i.workers.length}: ${i.workers.map((w) => clean(w.cause ?? 'n/a')).join(', ')}`
          : '0',
        i.reviews.length
          ? `${i.reviews.length}: ${i.reviews.map((r) => clean(r.verdict ?? r.outcome ?? 'n/a')).join(', ')}`
          : '0',
        minutes(i.minutes === null ? null : i.minutes * 60),
      ]),
    ),
    '',
    '## Needs you',
    '',
  );
  const held = issues.filter((i) => i.outcome === 'needs you');
  if (!held.length) out.push('none', '');
  else out.push(...held.map((i) => `- #${i.issue}: ${clean(i.reason ?? 'n/a')}`), '');
  return out.join('\n');
}

/** Writes `<events>/<run>/report.md` next to the event file of the run; returns its path. */
export function writeReport(run: Run): string {
  const file = path.join(path.dirname(run.file), run.run, 'report.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, renderReport(run));
  return file;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { run: { type: 'string' }, events: { type: 'string' } },
  });
  if (!values.run) {
    console.error('usage: run-report.mts --run <run id|event file> [--events <dir>]');
    process.exit(64);
  }
  const events = values.events ? path.resolve(values.events) : eventsDirectory();
  const run = findRun(values.run, events);
  if (!run) {
    console.error(`run-report: no events of a deliver@3 run ${values.run}`);
    process.exit(1);
  }
  console.log(writeReport(run));
}
