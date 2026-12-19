// The log of the github-quota gh wrapper in one place: where it lives, its columns, the class of a call (REST or
// GraphQL) and the retention. bin/gh (POSIX) writes it, report.mts reads it; a Windows wrapper reuses this module.
// Node >= 22.18 (erasable TypeScript, no dependencies).
import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Line 2 of bin/gh: setup, status and the wrapper itself recognise a copy of the wrapper by it. */
export const SHIM_MARKER =
  '# github-quota gh wrapper: logs one line per call, then runs the next gh on PATH unchanged';
/** Line 2 of the hand-made wrapper this one replaces (same log, same columns): setup overwrites it, remove deletes it. */
export const PREDECESSOR_MARKER =
  '# gh wrapper: writes one line per call to ~/.local/state/gh-calls/<day>.tsv, then runs the real gh.';

/** Tab-separated columns of one log line, in order. An empty value is written as `-`. */
export const COLUMNS = [
  'time', // UTC, 2026-12-19T07:35:12Z
  'parent', // command name of the parent process
  'grandparent', // command name of its parent
  'cwd', // working directory
  'run', // DELIVER_RUN
  'agent', // claude (CLAUDECODE), opencode (OPENCODE) or -
  'token', // app (GH_TOKEN or GITHUB_TOKEN starts with ghs_), login-env (another token in the env), login
  'method', // api calls: GET, POST, ...; other calls: -
  'call', // command words (`pr checks`) or `api <route>` without the query string
  'cache', // hit (304 from the ETag cache), miss (stored a new answer) or pass (not cached); - in older lines
] as const;

export type LogEntry = Record<(typeof COLUMNS)[number], string>;

export const RETENTION_DAYS = 14;

/** Directory of the daily log files `<UTC day>.tsv`. */
export function logDir(env: NodeJS.ProcessEnv = process.env): string {
  const state = env.XDG_STATE_HOME || join(env.HOME || homedir(), '.local/state');
  return join(state, 'gh-calls');
}

/** A line of COLUMNS, or of the older form without the last column `cache` (read as `-`). */
export function parseLine(line: string): LogEntry | undefined {
  const values = line.split('\t');
  if (values.length === COLUMNS.length - 1) values.push('-');
  if (values.length !== COLUMNS.length || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(values[0]))
    return undefined;
  return Object.fromEntries(COLUMNS.map((c, i) => [c, values[i]])) as LogEntry;
}

export type CallClass = 'rest' | 'graphql' | 'other';

/** Subcommands gh serves with GraphQL. */
export const GRAPHQL_CALLS = [
  'pr view',
  'pr list',
  'pr checks',
  'issue view',
  'issue list',
  'repo view',
];
/** Command groups gh serves with REST (core quota), besides `api <route>`. */
export const REST_GROUPS = ['run', 'release', 'label'];

/** The quota a call draws on: `api graphql` and GRAPHQL_CALLS GraphQL, `api <route>` and REST_GROUPS REST, the rest other. */
export function classify(call: string): CallClass {
  const words = call.split(' ');
  if (words[0] === 'api') return words[1] === 'graphql' ? 'graphql' : 'rest';
  if (GRAPHQL_CALLS.includes(words.slice(0, 2).join(' '))) return 'graphql';
  if (REST_GROUPS.includes(words[0])) return 'rest';
  return 'other';
}

/** Removes the daily files older than RETENTION_DAYS before `now`; returns the removed names. */
export function pruneLogs(dir: string, now = new Date()): string[] {
  if (!existsSync(dir)) return [];
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
  const removed: string[] = [];
  for (const name of readdirSync(dir)) {
    const day = /^(\d{4}-\d\d-\d\d)\.tsv$/.exec(name)?.[1];
    if (day && day < cutoff) {
      unlinkSync(join(dir, name));
      removed.push(name);
    }
  }
  return removed.sort();
}
