// The runs of the deliver loop, read from their agent-events (profile `deliver@3`) and from nothing else: one file
// `<events>/<run>.jsonl` per run. `run-metrics.mts` prints the numbers as JSON, `run-report.mts` renders them and
// `transcript-audit.mts` reads the sessions. Runs of another profile (the old loop) are not read. The text of the
// events was partly written by agents: it is data, stripped of control characters.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const PROFILE = 'deliver@3';

export type RunEvent = Record<string, unknown> & { type?: unknown };
export type Run = {
  /** The run id: the name of the event file without `.jsonl`. */
  run: string;
  file: string;
  /** `owner/repo` of the run. */
  repo: string;
  /** `origin.repo` of `run.started`. */
  origin: string;
  started: string;
  events: RunEvent[];
};

type Body = Record<string, unknown>;
const object = (value: unknown): Body =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Body) : {};
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim()
    ? value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
    : null;
const time = (event: RunEvent | undefined): number => Date.parse(String(event?.ts ?? ''));
const span = (from: RunEvent | undefined, to: RunEvent | undefined): number | null => {
  const seconds = (time(to) - time(from)) / 1000;
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null;
};

/** The run of an event file; `undefined` when it is missing or no `deliver@3` run. A torn line is skipped. */
export function readRunFile(file: string): Run | undefined {
  if (!file.endsWith('.jsonl') || !existsSync(file)) return undefined;
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const events = raw.split('\n').flatMap((line): RunEvent[] => {
    try {
      const value: unknown = JSON.parse(line);
      return value && typeof value === 'object' && !Array.isArray(value) ? [value as RunEvent] : [];
    } catch {
      return [];
    }
  });
  const first = events.find((e) => e.type === 'run.started');
  if (!first || !Array.isArray(first.profiles) || !first.profiles.includes(PROFILE))
    return undefined;
  return {
    run: path.basename(file, '.jsonl'),
    file,
    repo: text(object(first.subject).id) ?? '',
    origin: text(object(first.origin).repo) ?? '',
    started: String(first.ts ?? ''),
    events,
  };
}

/** A run by its id in `directory`, or by the path of its event file. */
export function findRun(value: string, directory: string | undefined): Run | undefined {
  if (value.endsWith('.jsonl')) return readRunFile(path.resolve(value));
  if (!directory || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) return undefined;
  return readRunFile(path.join(directory, `${value}.jsonl`));
}

/** The runs in `directory` whose `run.started` names `origin` (every run without one), oldest first. */
export function listRuns(directory: string | undefined, origin?: string): Run[] {
  if (!directory || !existsSync(directory)) return [];
  return readdirSync(directory)
    .flatMap((name) => readRunFile(path.join(directory, name)) ?? [])
    .filter((run) => origin === undefined || run.origin === origin)
    .sort((a, b) => a.started.localeCompare(b.started) || a.run.localeCompare(b.run));
}

export type SessionNumbers = {
  n: number;
  /** `succeeded`, `failed`, `cancelled`; `null`: the run has no end of the session. */
  outcome: string | null;
  tier: string | null;
  model: string | null;
  seconds: number | null;
  /** Why a session ended without a result. */
  error: string | null;
};
export type Worker = SessionNumbers & { cause: string | null };
export type Review = SessionNumbers & {
  verdict: string | null;
  /** The commit the verdict is for; `null`: no verdict, or a run from before the events named it. */
  head: string | null;
};
type Sessions = ({ kind: 'work' } & Worker) | ({ kind: 'review' } & Review);
export type IssueRun = {
  issue: number;
  title: string | null;
  /** `merged`, `needs you`, `cancelled`; `open`: the run has no end of the issue. */
  outcome: 'merged' | 'needs you' | 'cancelled' | 'open';
  /** Why the issue needs a person. */
  reason: string | null;
  /** The merged pull request. */
  pr: string | null;
  /** The run merged it itself (a `merge` step succeeded), not a person. */
  mergedByLoop: boolean;
  minutes: number | null;
  /** Worker and review sessions in the order they started. */
  sessions: Sessions[];
  workers: Worker[];
  reviews: Review[];
};
const issueOf = (event: RunEvent): number | undefined =>
  Number(/^issue-([1-9]\d*)$/.exec(String(event.task ?? ''))?.[1]) || undefined;

/** What a run did, per issue, in the order of the issue numbers. */
export function issuesOf(run: Run): IssueRun[] {
  const byIssue = new Map<number, RunEvent[]>();
  for (const event of run.events) {
    const issue = issueOf(event);
    if (!issue) continue;
    const own = byIssue.get(issue) ?? [];
    own.push(event);
    byIssue.set(issue, own);
  }
  return [...byIssue]
    .sort(([a], [b]) => a - b)
    .map(([issue, own]) => {
      const sessions: Sessions[] = [];
      own.forEach((event, at) => {
        if (event.type !== 'step.started') return;
        const name = String(object(event.step).name ?? '');
        const match = /^(work|review)-([1-9]\d*)$/.exec(name);
        if (!match) return;
        const end = own
          .slice(at + 1)
          .find((e) => e.type === 'step.finished' && object(e.step).name === name);
        const deliver = object(event.deliver);
        const base = {
          n: Number(match[2]),
          outcome: text(end?.outcome),
          tier: text(deliver.tier),
          model: text(deliver.model),
          seconds: end ? span(event, end) : null,
          error: end?.outcome === 'succeeded' ? null : text(end?.text),
        };
        sessions.push(
          match[1] === 'work'
            ? { kind: 'work', ...base, cause: text(deliver.cause) }
            : {
                kind: 'review',
                ...base,
                verdict: text(object(end?.deliver).verdict),
                head: text(object(end?.deliver).head),
              },
        );
      });
      const started = own.find((e) => e.type === 'task.started');
      const finished = own.filter((e) => e.type === 'task.finished').at(-1);
      const deliver = object(finished?.deliver);
      const title = text(object(started?.subject).title);
      const outcome =
        deliver.end === 'merged' || deliver.end === 'needs you'
          ? deliver.end
          : finished?.outcome === 'cancelled'
            ? 'cancelled'
            : 'open';
      const seconds = finished ? span(started, finished) : null;
      return {
        issue,
        title: title?.replace(new RegExp(`^#${issue} `), '') ?? null,
        outcome,
        reason: outcome === 'needs you' ? text(deliver.reason) : null,
        pr:
          outcome === 'merged' && Number.isInteger(deliver.pull) && run.repo
            ? `https://github.com/${run.repo}/pull/${String(deliver.pull)}`
            : null,
        mergedByLoop: own.some(
          (e) =>
            e.type === 'step.finished' &&
            object(e.step).name === 'merge' &&
            e.outcome === 'succeeded',
        ),
        minutes: seconds === null ? null : Math.round(seconds / 60),
        sessions,
        workers: sessions.flatMap((s) => {
          if (s.kind !== 'work') return [];
          const { kind: _, ...worker } = s;
          return [worker];
        }),
        reviews: sessions.flatMap((s) => {
          if (s.kind !== 'review') return [];
          const { kind: _, ...review } = s;
          return [review];
        }),
      };
    });
}

/** How the run ended, from its `run.finished`; `null`: it has none (still running, or it died). */
export function endOf(run: Run): {
  outcome: string | null;
  text: string | null;
} {
  const finished = run.events.filter((e) => e.type === 'run.finished').at(-1);
  return { outcome: text(finished?.outcome), text: text(finished?.text) };
}
