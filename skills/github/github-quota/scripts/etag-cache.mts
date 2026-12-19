// The ETag cache of the github-quota gh wrapper: bin/gh hands it a plain REST read (`gh api <route>`, GET, no
// field) and it revalidates the stored answer with If-None-Match, so an unchanged answer (304) costs no quota.
// Usage (by bin/gh only): node etag-cache.mts <real gh> api <route> [-X GET] [-H <header>]... [--jq <f>] [--silent]
// Every read asks GitHub: the cache never answers on its own. Anything else, an HTTP error, a jq error or a cache
// that cannot be read or written runs the real gh again uncached, so output, stderr and exit code are gh's.
// Entries: ${XDG_STATE_HOME:-~/.local/state}/gh-cache/<sha256 of host, token hash, route, headers>.json, mode 0600;
// never the token. Bounded by age and total size, pruned on each store (nothing is scheduled).
// Node >= 22.18 (erasable TypeScript, no dependencies).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_AGE_DAYS = 7;
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;

export type Read = { route: string; headers: string[]; jq?: string; silent: boolean };

/** The read of a cacheable `gh api` call (the allow-list of bin/gh), else undefined. */
export function parseRead(args: string[]): Read | undefined {
  if (args[0] !== 'api') return undefined;
  let route: string | undefined;
  let jq: string | undefined;
  let silent = false;
  const headers: string[] = [];
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    const next = () => (i + 1 < args.length ? args[++i] : undefined);
    if (a === '-X' || a === '--method') {
      if (next() !== 'GET') return undefined;
    } else if (a === '-XGET' || a === '--method=GET') {
      // the default
    } else if (a === '-H' || a === '--header') {
      const h = next();
      if (h === undefined) return undefined;
      headers.push(h);
    } else if (a.startsWith('--header=')) headers.push(a.slice('--header='.length));
    else if (a.startsWith('-H')) headers.push(a.slice(2));
    else if (a === '-q' || a === '--jq') jq = next();
    else if (a.startsWith('--jq=')) jq = a.slice('--jq='.length);
    else if (a.startsWith('-q')) jq = a.slice(2);
    else if (a === '--silent') silent = true;
    else if (a.startsWith('-')) return undefined;
    else if (route === undefined) route = a;
    else return undefined;
    if (jq === '') return undefined;
  }
  if (!route || route === 'graphql' || /[{}]/.test(route) || route.includes('://'))
    return undefined;
  if (headers.some((h) => /^if-/i.test(h))) return undefined;
  return { route, headers, jq, silent };
}

export function cacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const state = env.XDG_STATE_HOME || join(env.HOME || homedir(), '.local/state');
  return join(state, 'gh-cache');
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** The entry name: a hash of host, the hash of the token, route and the headers (Accept among them). */
export function entryId(host: string, token: string, read: Read): string {
  const headers = read.headers
    .map((h) => {
      const at = h.indexOf(':');
      return at < 0 ? h.trim() : `${h.slice(0, at).trim().toLowerCase()}:${h.slice(at + 1).trim()}`;
    })
    .sort();
  return sha256(JSON.stringify(['v1', host, sha256(token), read.route, headers]));
}

type Entry = { etag: string; body: Buffer; file: string };

function readEntry(dir: string, id: string): Entry | undefined {
  const file = join(dir, `${id}.json`);
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (raw?.id !== id || typeof raw.etag !== 'string' || !/^[\x20-\x7e]+$/.test(raw.etag))
      return undefined;
    if (typeof raw.body !== 'string') return undefined;
    return { etag: raw.etag, body: Buffer.from(raw.body, 'base64'), file };
  } catch {
    return undefined; // missing, unreadable or broken: a miss
  }
}

function storeEntry(dir: string, id: string, etag: string, body: Buffer) {
  if (body.length > MAX_ENTRY_BYTES || !/^[\x20-\x7e]+$/.test(etag)) return;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const tmp = join(dir, `.${id}.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify({ id, etag, body: body.toString('base64') }), {
      mode: 0o600,
    });
    renameSync(tmp, join(dir, `${id}.json`));
    pruneCache(dir);
  } catch {
    // a cache that cannot be written only costs the next 304
  }
}

/** Removes entries unused for MAX_AGE_DAYS, then the least recently used until the rest fits MAX_TOTAL_BYTES. */
export function pruneCache(dir: string, now = Date.now(), maxTotal = MAX_TOTAL_BYTES): string[] {
  const removed: string[] = [];
  const files: { name: string; size: number; mtime: number }[] = [];
  for (const name of readdirSync(dir)) {
    try {
      const st = statSync(join(dir, name));
      const stale =
        now - st.mtimeMs > (name.endsWith('.tmp') ? 3_600_000 : MAX_AGE_DAYS * 86_400_000);
      if (stale) {
        unlinkSync(join(dir, name));
        removed.push(name);
      } else if (name.endsWith('.json')) files.push({ name, size: st.size, mtime: st.mtimeMs });
    } catch {
      // gone meanwhile
    }
  }
  let total = files.reduce((n, f) => n + f.size, 0);
  for (const f of files.sort((a, b) => a.mtime - b.mtime)) {
    if (total <= maxTotal) break;
    try {
      unlinkSync(join(dir, f.name));
      removed.push(f.name);
    } catch {
      // gone meanwhile
    }
    total -= f.size;
  }
  return removed;
}

type Answer = { status: number; etag?: string; body: Buffer };

/** The output of `gh api -i`: a status line, headers, an empty line, the body. */
export function parseInclude(out: Buffer): Answer | undefined {
  const end = out.indexOf('\r\n\r\n');
  if (end < 0) return undefined;
  const head = out.subarray(0, end).toString('latin1').split(/\r?\n/);
  const status = /^HTTP\/\S+ (\d{3})/.exec(head[0])?.[1];
  if (!status) return undefined;
  const etag = head
    .slice(1)
    .find((l) => /^etag:/i.test(l))
    ?.slice(5)
    .trim();
  return { status: Number(status), etag: etag || undefined, body: out.subarray(end + 4) };
}

/** A number of jq's output, kept as its source text (an integer beyond 2^53 stays exact, like in gh). */
class Num {
  readonly source: string;
  constructor(source: string) {
    this.source = source;
  }
}

/** One value as gh prints a --jq result: compact, keys sorted, <, > and & escaped like Go. */
function encode(v: unknown): string {
  if (v === null) return 'null';
  if (v instanceof Num)
    return /^-?\d+$/.test(v.source) ? v.source : JSON.stringify(Number(v.source));
  if (typeof v === 'string')
    return JSON.stringify(v).replace(
      /[<>&\u2028\u2029]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
  if (Array.isArray(v)) return `[${v.map(encode).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys.map((k) => `${encode(k)}:${encode(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Output of `gh api --jq <filter>` for a body, by the jq binary; undefined when jq fails. */
export function applyJq(filter: string, body: Buffer, jq = 'jq'): string | undefined {
  // gh runs the filter with gojq, which keeps no key order: it walks an object's keys sorted (`.[]`, `to_entries`,
  // `add`). jq keeps the order of the body, so the keys are sorted first.
  const sorted = spawnSync(jq, ['-S', '-c', '.'], { input: body, maxBuffer: 1 << 30 });
  if (sorted.error || sorted.status !== 0) return undefined;
  const r = spawnSync(jq, ['-c', filter], {
    input: sorted.stdout,
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  });
  if (r.error || r.status !== 0) return undefined;
  const lines = r.stdout.split('\n');
  if (lines.at(-1) === '') lines.pop();
  try {
    return lines
      .map((line) => {
        const v: unknown = JSON.parse(line, (_k, value, ctx?: { source?: string }) =>
          typeof value === 'number' ? new Num(ctx?.source ?? String(value)) : value,
        );
        if (v === null) return '\n';
        return `${typeof v === 'string' ? v : encode(v)}\n`;
      })
      .join('');
  } catch {
    return undefined;
  }
}

function tokenOf(gh: string, env: NodeJS.ProcessEnv): string | undefined {
  const host = env.GH_HOST || 'github.com';
  if (host === 'github.com' && (env.GH_TOKEN || env.GITHUB_TOKEN))
    return env.GH_TOKEN || env.GITHUB_TOKEN;
  const r = spawnSync(gh, ['auth', 'token', '--hostname', host], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return (r.status === 0 && r.stdout.trim()) || undefined;
}

export type Outcome = 'hit' | 'miss' | 'pass';

/** Runs one call; writes its output and returns the exit code and what the cache did. */
export function run(gh: string, args: string[], env: NodeJS.ProcessEnv): [number, Outcome] {
  const pass = (): [number, Outcome] => {
    const r = spawnSync(gh, args, { env, stdio: 'inherit' });
    return [r.status ?? 1, 'pass'];
  };
  const read = parseRead(args);
  if (!read || env.GITHUB_QUOTA_CACHE === 'off') return pass();
  const token = tokenOf(gh, env);
  if (!token) return pass();
  const dir = cacheDir(env);
  const id = entryId(env.GH_HOST || 'github.com', token, read);
  const entry = readEntry(dir, id);
  const request = ['api', read.route, ...read.headers.flatMap((h) => ['-H', h]), '-i'];
  if (entry) request.push('-H', `If-None-Match: ${entry.etag}`);
  let r: SpawnSyncReturns<Buffer>;
  try {
    r = spawnSync(gh, request, { env, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 30 });
  } catch {
    return pass();
  }
  const answer = r.stdout ? parseInclude(r.stdout) : undefined;
  let body: Buffer;
  let outcome: Outcome;
  if (entry && answer?.status === 304) {
    body = entry.body;
    outcome = 'hit';
    try {
      const now = new Date();
      utimesSync(entry.file, now, now);
    } catch {
      // the next store prunes it a little earlier
    }
  } else if (r.status === 0 && answer && answer.status >= 200 && answer.status < 300) {
    body = answer.body;
    outcome = 'miss';
    if (answer.status === 200 && answer.etag) storeEntry(dir, id, answer.etag, body);
  } else return pass();
  let out: string | Uint8Array = body;
  if (read.jq !== undefined) {
    const filtered = applyJq(read.jq, body);
    if (filtered === undefined) return pass();
    out = filtered;
  }
  if (outcome === 'miss' && r.stderr?.length) process.stderr.write(r.stderr);
  if (!read.silent) process.stdout.write(out);
  return [0, outcome];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [gh, ...args] = process.argv.slice(2);
  const { GH_QUOTA_LOG_LINE: line, GH_QUOTA_LOG_FILE: file, ...env } = process.env;
  let code: number;
  let outcome: Outcome;
  try {
    [code, outcome] = run(gh, args, env);
  } catch {
    // never fail because of the cache: nothing was printed yet, so run the call as gh would
    code = spawnSync(gh, args, { env, stdio: 'inherit' }).status ?? 1;
    outcome = 'pass';
  }
  if (line && file) {
    try {
      appendFileSync(file, `${line}\t${outcome}\n`);
    } catch {
      // a log that cannot be written is skipped silently
    }
  }
  process.exitCode = code;
}
