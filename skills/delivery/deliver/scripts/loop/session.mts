// One agent session of the loop and its checked result (#1769). The only module that starts a session: the harness
// object (`harness/`) builds the command line and reads the output; this module starts the session in a process group
// of its own with its own temp dir, logs its output, ends it after 55 minutes or on a stop, ends whatever it left
// running, and checks its result with `parse`. Every end maps to one result; no error is thrown, none leaves a
// process of the session running.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createScratch, type Scratch } from '../scratch.mts';
import { withoutHidden } from '../worker-env.mts';
import { DEFAULT_HARNESS, type Harness, type Shown } from './harness/index.mts';

/** 55 minutes: the token of the GitHub App lives for one hour. */
export const SESSION_TIMEOUT_MS = 55 * 60 * 1000;
/** Between SIGTERM and SIGKILL of the process group. */
export const KILL_GRACE_MS = 10 * 1000;
/** A session that returned its result and does not exit within this long is ended. */
export const LINGER_MS = 30 * 1000;

export type SessionInput<T> = {
  prompt: string;
  model?: string;
  effort?: string;
  cwd: string;
  /** The environment of the session; the variables of `HIDDEN_ENV` are dropped, `TMPDIR` is its own. */
  env?: NodeJS.ProcessEnv;
  /** The path of a JSON schema file, for a harness that checks the result against one. */
  schema?: string;
  /** Decides whether the result is valid (`results.mts`): `undefined` refuses it. */
  parse(content: string): T | undefined;
  /** The output of the session goes here (a file of the run folder). */
  logFile: string;
  signal?: AbortSignal;
  /** Shell command prefixes the session may not run. */
  deny?: string[];
  /** Called once, as soon as the harness names the session id. */
  onSessionId?(id: string): void;
  /** Each readable line of the session while it runs (its text, its tool calls), for the console. */
  onShow?(line: Shown): void;
  /** Default: the harness of the loop. */
  harness?: Harness;
  /** Defaults: `SESSION_TIMEOUT_MS`, `KILL_GRACE_MS`, `LINGER_MS` (tests shorten them). */
  timeoutMs?: number;
  killGraceMs?: number;
  lingerMs?: number;
};

export type SessionResult<T> =
  | { ok: true; value: T; sessionId?: string }
  | { ok: false; cause: 'timeout' | 'stopped' | 'failed'; detail: string; sessionId?: string };

type End =
  | { kind: 'exit'; code: number | null; signal: string | null }
  | { kind: 'linger' }
  | { kind: 'error'; message: string }
  | { kind: 'timeout' }
  | { kind: 'stopped' };

const delay = (ms: number) => new Promise((done) => setTimeout(done, ms));
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A process that exists and is no zombie (a zombie is gone, only not yet reaped). */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    // the state is the field after the parenthesised command name
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return true;
  }
}

const groupAlive = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
};

const signalGroup = (group: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-group, signal);
  } catch {
    // the group is gone
  }
};

async function waitGone(group: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (groupAlive(group)) {
    if (Date.now() >= until) return false;
    await delay(20);
  }
  return true;
}

/** Ends every process of the group: SIGTERM, SIGKILL after `graceMs`. */
export async function endGroup(group: number, graceMs: number): Promise<void> {
  if (!groupAlive(group)) return;
  signalGroup(group, 'SIGTERM');
  if (await waitGone(group, graceMs)) return;
  signalGroup(group, 'SIGKILL');
  await waitGone(group, 5000);
}

/** The JSON a session returned as its last message: the whole text, a closing fenced block or the last line. */
function candidates(content: string): string[] {
  const text = content.trim();
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)?.[1];
  const last = text.split('\n').pop()?.trim();
  return [...new Set([text, fenced, last].filter((c): c is string => !!c))];
}

function check<T>(content: string, parse: (content: string) => T | undefined): T | undefined {
  for (const candidate of candidates(content)) {
    try {
      const value = parse(candidate);
      if (value !== undefined) return value;
    } catch {
      // a parser that throws refuses the result
    }
  }
  return undefined;
}

const shortened = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 200 ? `${flat.slice(0, 200)}…` : flat;
};

/** Starts one session and returns its checked result; never throws. */
export async function runSession<T>(input: SessionInput<T>): Promise<SessionResult<T>> {
  try {
    return await run(input);
  } catch (error) {
    return { ok: false, cause: 'failed', detail: message(error) };
  }
}

async function run<T>(input: SessionInput<T>): Promise<SessionResult<T>> {
  const harness = input.harness ?? DEFAULT_HARNESS;
  const timeoutMs = input.timeoutMs ?? SESSION_TIMEOUT_MS;
  if (input.signal?.aborted)
    return { ok: false, cause: 'stopped', detail: 'stopped before the session started' };
  let schema: string | undefined;
  if (input.schema !== undefined) {
    try {
      schema = readFileSync(input.schema, 'utf8');
    } catch (error) {
      return { ok: false, cause: 'failed', detail: `schema ${input.schema}: ${message(error)}` };
    }
  }
  const argv = harness.command({
    prompt: input.prompt,
    model: input.model,
    effort: input.effort,
    schema,
    deny: input.deny,
  });
  mkdirSync(path.dirname(input.logFile), { recursive: true });
  const log = createWriteStream(input.logFile, { flags: 'a' });
  log.on('error', () => {
    // a log that cannot be written does not end the session
  });
  let scratch: Scratch | undefined;
  let group: number | undefined;
  let sessionId: string | undefined;
  let final: { content: string } | { error: string } | undefined;
  try {
    scratch = createScratch();
    const [file, ...args] = argv;
    if (!file) return { ok: false, cause: 'failed', detail: 'the harness built no command' };
    const child = spawn(file, args, {
      cwd: input.cwd,
      env: { ...withoutHidden(input.env ?? process.env), ...scratch.env },
      // a process group of its own: its end takes everything the session started
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    group = child.pid;
    scratch.started(child.pid);
    child.stderr?.pipe(log, { end: false });
    if (!child.stdout) throw new Error('the session has no output stream');
    const lines = createInterface({ input: child.stdout });
    const drained = new Promise<void>((done) => lines.once('close', done));
    const end = await new Promise<End>((resolve) => {
      const timers: NodeJS.Timeout[] = [];
      let finished = false;
      // a timer never keeps the caller alive, and none is set once the session ended
      const later = (ms: number, value: End) => {
        if (!finished) timers.push(setTimeout(() => finish(value), ms).unref());
      };
      const onAbort = () => finish({ kind: 'stopped' });
      const finish = (value: End) => {
        if (finished) return;
        finished = true;
        timers.forEach(clearTimeout);
        input.signal?.removeEventListener('abort', onAbort);
        resolve(value);
      };
      later(timeoutMs, { kind: 'timeout' });
      input.signal?.addEventListener('abort', onAbort, { once: true });
      child.once('error', (error) => finish({ kind: 'error', message: error.message }));
      child.once('exit', (code, signal) => finish({ kind: 'exit', code, signal }));
      lines.on('line', (line) => {
        log.write(`${line}\n`);
        if (input.onShow)
          try {
            for (const shown of harness.show(line)) input.onShow(shown);
          } catch {
            // the console does not end the session
          }
        const read = harness.read(line);
        if (read.sessionId && !sessionId) {
          sessionId = read.sessionId;
          try {
            input.onSessionId?.(sessionId);
          } catch {
            // the caller's record of the id does not end the session
          }
        }
        if (read.final && !final) {
          final = read.final;
          later(input.lingerMs ?? LINGER_MS, { kind: 'linger' });
        }
      });
    });
    if (group !== undefined) await endGroup(group, input.killGraceMs ?? KILL_GRACE_MS);
    group = undefined;
    // the lines the session printed before its end are read before the result is checked
    const cap = { clear: () => {} };
    await Promise.race([
      drained,
      new Promise<void>((done) => {
        const timer = setTimeout(done, 2000);
        cap.clear = () => clearTimeout(timer);
      }),
    ]);
    cap.clear();
    lines.close();
    return result(end, final, (content) => input.parse(content), timeoutMs, sessionId);
  } finally {
    if (group !== undefined) await endGroup(group, input.killGraceMs ?? KILL_GRACE_MS);
    await new Promise<void>((done) => log.end(done));
    scratch?.remove();
  }
}

function result<T>(
  end: End,
  final: { content: string } | { error: string } | undefined,
  parse: (content: string) => T | undefined,
  timeoutMs: number,
  sessionId: string | undefined,
): SessionResult<T> {
  const failed = (detail: string): SessionResult<T> => ({
    ok: false,
    cause: 'failed',
    detail,
    sessionId,
  });
  if (end.kind === 'timeout')
    return {
      ok: false,
      cause: 'timeout',
      detail: `no end after ${Math.round(timeoutMs / 1000)} s`,
      sessionId,
    };
  if (end.kind === 'stopped')
    return { ok: false, cause: 'stopped', detail: 'stopped by the run', sessionId };
  if (end.kind === 'error') return failed(`the session did not start: ${end.message}`);
  if (end.kind === 'exit' && end.signal) return failed(`the session ended by ${end.signal}`);
  if (end.kind === 'exit' && end.code !== 0) return failed(`the session exited with ${end.code}`);
  if (!final) return failed('the session ended without a result');
  if ('error' in final) return failed(final.error);
  const value = check(final.content, parse);
  if (value === undefined) return failed(`the result is not valid: ${shortened(final.content)}`);
  return { ok: true, value, sessionId };
}
