// The shared sccache server of the machine (#1554). A cargo call whose rustc wrapper is sccache starts a server when
// none runs, and the server inherits the caller's environment. Started from inside a worker session it keeps the
// session's TMPDIR (`scratch.mts`), outlives the session and fails every later compile once that directory is removed.
// So the loop starts the server itself, with its own environment, before a session starts, and keeps it from exiting
// between sessions. It never fails the run: a sccache that cannot start is logged once.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** How often the loop makes sure the server runs, at most. */
export const CHECK_EVERY_MS = 60_000;

const isSccache = (value: string): boolean =>
  /(^|[\\/])sccache(\.exe)?$/i.test(value.trim().replace(/^["']|["']$/g, ''));

/** `rustc-wrapper` under `[build]` (or `build.rustc-wrapper`) of a cargo config, else nothing. */
export function configWrapper(toml: string): string | undefined {
  let section = '';
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const header = /^\[\s*([^\]]+?)\s*\]$/.exec(line);
    if (header) {
      section = header[1] ?? '';
      continue;
    }
    const pair = /^([\w.-]+)\s*=\s*["']([^"']*)["']$/.exec(line);
    if (!pair) continue;
    const key = section ? `${section}.${pair[1]}` : pair[1];
    if (key === 'build.rustc-wrapper') return pair[2];
  }
  return undefined;
}

/**
 * The sccache command when sccache is the rustc wrapper of the machine, else nothing: `RUSTC_WRAPPER`, then
 * `CARGO_BUILD_RUSTC_WRAPPER` (an empty value turns the wrapper off, as for cargo), then `$CARGO_HOME/config.toml`.
 */
export function sccacheWrapper(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): string | undefined {
  for (const name of ['RUSTC_WRAPPER', 'CARGO_BUILD_RUSTC_WRAPPER']) {
    const value = env[name];
    if (value !== undefined) return isSccache(value) ? value.trim() : undefined;
  }
  const cargoHome = env.CARGO_HOME || path.join(home, '.cargo');
  for (const file of ['config.toml', 'config']) {
    let text: string;
    try {
      text = read(path.join(cargoHome, file));
    } catch {
      continue;
    }
    const value = configWrapper(text);
    return value !== undefined && isSccache(value) ? value.trim() : undefined;
  }
  return undefined;
}

/** `started`: a new server; `running`: one was already there; `failed`: with the first line sccache printed. */
export type StartResult = { outcome: 'started' | 'running' | 'failed'; detail?: string };

/** Starts the server with `env` and `SCCACHE_IDLE_TIMEOUT=0` unless the owner set one. */
export function startServer(command: string, env: NodeJS.ProcessEnv): StartResult {
  const result = spawnSync(command, ['--start-server'], {
    env: { ...env, SCCACHE_IDLE_TIMEOUT: env.SCCACHE_IDLE_TIMEOUT ?? '0' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000,
  });
  if (result.status === 0) return { outcome: 'started' };
  const text = `${result.stderr ?? ''}${result.stdout ?? ''}`;
  if (/address (already )?in use/i.test(text)) return { outcome: 'running' };
  const detail = result.error?.message ?? text.trim().split('\n').at(-1) ?? `exit ${result.status}`;
  return { outcome: 'failed', detail };
}

/**
 * The check before every session: when sccache is the wrapper, make sure a server runs that the loop started, at most
 * once per `CHECK_EVERY_MS`. `DELIVER_BUILD_CACHE=off` turns it off.
 */
export function buildCacheGuard({
  env = process.env,
  home = os.homedir(),
  start = startServer,
  now = Date.now,
}: {
  env?: NodeJS.ProcessEnv;
  home?: string;
  start?: typeof startServer;
  now?: () => number;
} = {}): (log: (text: string) => void) => void {
  let command: string | undefined | null = null;
  let last = -Infinity;
  let warned = false;
  return (log) => {
    if (env.DELIVER_BUILD_CACHE === 'off') return;
    if (command === null) command = sccacheWrapper(env, home);
    if (command === undefined || now() - last < CHECK_EVERY_MS) return;
    last = now();
    const result = start(command, env);
    if (result.outcome === 'started')
      log('sccache server started by the loop (no session starts it)');
    if (result.outcome === 'failed' && !warned) {
      warned = true;
      log(
        `sccache server not started: ${result.detail}; a session may start one with its own TMPDIR`,
      );
    }
  };
}

/** The guard of this process: one for all repositories of a run. */
export const ensureBuildCache = buildCacheGuard();
