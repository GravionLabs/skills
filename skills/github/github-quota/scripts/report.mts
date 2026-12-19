// Reports one day of the github-quota log: per UTC hour the calls split into REST and GraphQL, per working
// directory and agent, per call, and the polls (the same call from the same directory, with the shortest gap), and
// the cache results (hit, miss, pass) of the ETag cache.
// Then removes log files older than 14 days.
// Usage: node report.mts [--day <YYYY-MM-DD>]   (default: today, UTC)
// Exit 0 ok (also without a log for the day), 2 usage error. Node >= 22.18 (erasable TypeScript, no dependencies).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { classify, logDir, parseLine, pruneLogs, type LogEntry } from './log-format.mts';

const USAGE = 'usage: node report.mts [--day <YYYY-MM-DD>]';

const count = (n: number) => String(n).padStart(6);

function tally<T>(items: T[], key: (item: T) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const item of items) m.set(key(item), (m.get(key(item)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function split(entries: LogEntry[]): string {
  const c = { rest: 0, graphql: 0, other: 0 };
  const cache = { hit: 0, miss: 0, pass: 0 };
  for (const e of entries) {
    c[classify(e.call)]++;
    if (e.cache in cache) cache[e.cache as keyof typeof cache]++;
  }
  const cached = cache.hit + cache.miss + cache.pass;
  return `${entries.length} call${entries.length === 1 ? '' : 's'}: REST ${c.rest}, GraphQL ${c.graphql}, other ${c.other}${
    cached ? `; cache: hit ${cache.hit}, miss ${cache.miss}, pass ${cache.pass}` : ''
  }`;
}

type Poll = { call: string; cwd: string; calls: number; gap: number };

/** The same call from the same directory more than once, with the shortest gap in seconds. */
export function polls(entries: LogEntry[]): Poll[] {
  const groups = new Map<string, LogEntry[]>();
  for (const e of entries) {
    const k = `${e.call}\t${e.cwd}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const result: Poll[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const times = group.map((e) => Date.parse(e.time)).sort((a, b) => a - b);
    const gap = Math.min(...times.slice(1).map((t, i) => (t - times[i]) / 1000));
    result.push({ call: group[0].call, cwd: group[0].cwd, calls: group.length, gap });
  }
  return result.sort((a, b) => b.calls - a.calls || a.gap - b.gap || a.call.localeCompare(b.call));
}

export function report(day: string, entries: LogEntry[]): string {
  if (!entries.length) return `${day} (UTC): no calls logged\n`;
  const out = [`${day} (UTC): ${split(entries)}`];
  const hours = new Map<string, LogEntry[]>();
  for (const e of entries) {
    const h = e.time.slice(11, 13);
    hours.set(h, [...(hours.get(h) ?? []), e]);
  }
  for (const [hour, list] of [...hours].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push('', `${hour}:00 UTC: ${split(list)}`, '  by directory and agent:');
    for (const [k, n] of tally(list, (e) => `${e.cwd}  ${e.agent}`)) out.push(`${count(n)}  ${k}`);
    out.push('  by call:');
    for (const [k, n] of tally(list, (e) => `${classify(e.call).padEnd(7)}  ${e.call}`))
      out.push(`${count(n)}  ${k}`);
    const p = polls(list);
    out.push(p.length ? '  polls (same call, same directory):' : '  polls: none');
    for (const { call, cwd, calls, gap } of p)
      out.push(`${count(calls)}  ${call}  ${cwd}  shortest gap ${gap} s`);
  }
  return `${out.join('\n')}\n`;
}

export function readDay(dir: string, day: string): LogEntry[] {
  const file = join(dir, `${day}.tsv`);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .map(parseLine)
    .filter((e): e is LogEntry => !!e && e.time.startsWith(day));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === '--help' || args[0] === '-h') {
    console.log(USAGE);
    process.exit(0);
  }
  let day = new Date().toISOString().slice(0, 10);
  if (args.length === 2 && args[0] === '--day') day = args[1];
  else if (args.length) {
    console.error(USAGE);
    process.exit(2);
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day))) {
    console.error(`report: not a date: ${day}`);
    process.exit(2);
  }
  const dir = logDir();
  const entries = readDay(dir, day);
  pruneLogs(dir);
  process.stdout.write(report(day, entries));
}
