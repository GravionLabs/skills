// The numbers that steer the loop (#1655), from the agent-events of one or more runs: fix rounds per issue, red CI after
// a green gate of the loop, gate time, and hand-overs and set-asides by reason code. `run-report.mts` renders them,
// `retro` (`run-metrics.mts`) prints them as JSON. What the events do not carry (a run of before #1652 or #1654) is
// `null`, never 0.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type RunEvent, readRunEvents } from './gates/limits.mts';

export type IssueRef = { issue: number; repo?: string };
export type RunNumbers = {
  /** The `fix-<n>` steps of each issue: review findings, a red gate, a red check. */
  fixRounds: (IssueRef & { rounds: number })[];
  distribution: { rounds: number; issues: number }[];
  /** CI red after the gate of the loop passed; `null`: the run has no green gate of the issue. */
  redCi: (IssueRef & { red: number | null })[];
  /** Per gate name, over the written `deliver.gate` events; `seconds` of the `measured` ones, `null` without any. */
  gates: { gate: string; events: number; measured: number; seconds: number | null }[];
  slowest: { gate: string; issue: number | null; repo?: string; result: string; seconds: number }[];
  handovers: {
    reasonCode: string | null;
    handovers: number;
    asides: number;
    issues: IssueRef[];
  }[];
};

/** How many of the slowest gate calls are named. */
export const SLOWEST = 5;

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim() : '';

/** The issue an event names: in `deliver.issue`, or in its task `issue-<n>` (`<repo>:issue-<n>` in an Objective run). */
function refOf(event: RunEvent): IssueRef | undefined {
  const deliver = object(event.deliver);
  const task = /^(?:(.+):)?issue-([1-9]\d*)$/.exec(String(event.task ?? ''));
  const issue = task ? Number(task[2]) : Number(deliver.issue);
  if (!Number.isInteger(issue) || issue <= 0) return undefined;
  const repo = text(deliver.repo) || task?.[1];
  return { issue, ...(repo && { repo }) };
}

export type Wanted = { issues?: number[]; repo?: string };

/**
 * The numbers of `runs`, one list of events per run. `issues` and `repo` keep the events of those only. An issue is
 * named with its repository only when the events name more than one.
 */
export function numbersOf(runs: RunEvent[][], wanted: Wanted = {}): RunNumbers {
  const repos = new Set(runs.flat().flatMap((e) => refOf(e)?.repo ?? []));
  const several = repos.size > 1;
  type Issue = IssueRef & { rounds: number; red: number | null; worked: boolean };
  const issues = new Map<string, Issue>();
  const gates = new Map<string, { events: number; measured: number; seconds: number }>();
  const slowest: RunNumbers['slowest'] = [];
  const handovers = new Map<string | null, RunNumbers['handovers'][number]>();

  for (const run of runs) {
    const fixSteps = new Set<string>();
    const green = new Set<string>();
    const ended = new Map<string, { event: RunEvent; ref: IssueRef }>();
    for (const event of run) {
      const found = refOf(event);
      // the gate of a milestone names no issue
      if (found && wanted.issues && !wanted.issues.includes(found.issue)) continue;
      if (several && wanted.repo && found?.repo && found.repo !== wanted.repo) continue;
      const deliver = object(event.deliver);
      const ref = found && {
        issue: found.issue,
        ...(several && found.repo && { repo: found.repo }),
      };
      const key = ref ? `${ref.repo ?? ''}#${ref.issue}` : '';
      let issue: Issue | undefined;
      if (ref) {
        issue = issues.get(key) ?? { ...ref, rounds: 0, red: null, worked: false };
        issues.set(key, issue);
      }
      const step = text(object(event.step).name);
      if (event.type === 'step.started' && issue && deliver.role) {
        issue.worked = true;
        // a second try writes the step again
        if (/^fix-\d+$/.test(step) && !fixSteps.has(`${key} ${step}`)) {
          fixSteps.add(`${key} ${step}`);
          issue.rounds += 1;
        }
      }
      const gate = event.type === 'deliver.gate' ? text(deliver.gate) : '';
      if (gate) {
        const sum = gates.get(gate) ?? { events: 0, measured: 0, seconds: 0 };
        gates.set(gate, sum);
        sum.events += 1;
        if (typeof deliver.ms === 'number' && Number.isFinite(deliver.ms)) {
          sum.measured += 1;
          sum.seconds += deliver.ms / 1000;
          slowest.push({
            gate,
            issue: ref?.issue ?? null,
            ...(ref?.repo && { repo: ref.repo }),
            result: text(deliver.result),
            seconds: deliver.ms / 1000,
          });
        }
      }
      if (!issue) continue;
      if (gate === 'gate' && deliver.result === 'pass' && deliver.skipped !== true) {
        issue.red ??= 0;
        green.add(key);
      }
      const red =
        (event.type === 'deliver.rerun' && text(deliver.why).startsWith('red: ')) ||
        (gate === 'merge-approved' &&
          deliver.result === 'fail' &&
          text(deliver.reason).startsWith('red: ')) ||
        (event.type === 'step.started' && Array.isArray(deliver.queueRed));
      // one red head counts once: the next one needs the gate to pass again
      if (red && green.delete(key)) issue.red = (issue.red ?? 0) + 1;
      if (event.type === 'deliver.handover' || event.type === 'deliver.aside')
        ended.set(key, { event, ref: ref! });
    }
    // the last end of an issue in the run, as the flow of the report shows it
    for (const { event, ref } of ended.values()) {
      const code = text(event.reason).startsWith('deliver.') ? text(event.reason) : null;
      const group = handovers.get(code) ?? {
        reasonCode: code,
        handovers: 0,
        asides: 0,
        issues: [],
      };
      handovers.set(code, group);
      group[event.type === 'deliver.handover' ? 'handovers' : 'asides'] += 1;
      if (!group.issues.some((i) => i.issue === ref.issue && i.repo === ref.repo))
        group.issues.push(ref);
    }
  }

  const byIssue = (a: IssueRef, b: IssueRef) =>
    (a.repo ?? '').localeCompare(b.repo ?? '') || a.issue - b.issue;
  const worked = [...issues.values()].filter((i) => i.worked).sort(byIssue);
  const named = ({ issue, repo }: Issue) => ({ issue, ...(repo && { repo }) });
  const distribution = new Map<number, number>();
  for (const i of worked) distribution.set(i.rounds, (distribution.get(i.rounds) ?? 0) + 1);
  return {
    fixRounds: worked.map((i) => ({ ...named(i), rounds: i.rounds })),
    distribution: [...distribution]
      .sort((a, b) => a[0] - b[0])
      .map(([rounds, count]) => ({ rounds, issues: count })),
    redCi: worked.map((i) => ({ ...named(i), red: i.red })),
    gates: [...gates]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([gate, sum]) => ({
        gate,
        events: sum.events,
        measured: sum.measured,
        seconds: sum.measured ? Number(sum.seconds.toFixed(3)) : null,
      })),
    slowest: slowest.sort((a, b) => b.seconds - a.seconds).slice(0, SLOWEST),
    handovers: [...handovers.values()].sort((a, b) =>
      (a.reasonCode ?? '').localeCompare(b.reasonCode ?? ''),
    ),
  };
}

/**
 * The events of the run of a run folder `<yyyymmdd>T<hhmmss>-<pid>`: the event file whose `run.started` names that
 * pid within ten minutes of that time. `undefined` when it is gone or the folder name is none of the loop.
 */
export function runEventsOfFolder(
  directory: string,
  folder: string,
): { file: string; events: RunEvent[] } | undefined {
  const name = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)-(\d+)$/.exec(path.basename(folder));
  if (!name || !existsSync(directory)) return undefined;
  const [, y, mo, d, h, mi, s, pid] = name;
  const started = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  for (const entry of readdirSync(directory)) {
    if (!entry.endsWith('.jsonl')) continue;
    const file = path.join(directory, entry);
    let first: Record<string, unknown>;
    try {
      first = object(JSON.parse(readFileSync(file, 'utf8').split('\n', 1)[0] as string));
    } catch {
      continue;
    }
    if (
      first.type === 'run.started' &&
      String(object(first.host)['jsonl-file.pid']) === pid &&
      Math.abs(Date.parse(String(first.ts)) - started) < 600_000
    )
      return { file, events: readRunEvents(directory, entry.slice(0, -'.jsonl'.length)) ?? [] };
  }
  return undefined;
}
