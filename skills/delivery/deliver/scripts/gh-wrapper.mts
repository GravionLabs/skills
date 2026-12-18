// The opt-in `gh` wrapper (#1565), started by `../bin/gh` in front of the real `gh`: a read of a repository runs with an
// installation token of the GitHub App, every other call runs unchanged with the login. In doubt it is the login.
import { spawn, spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appKeyOf, mintReadToken } from './loop/app-token.mts';
import { isRead, REPO_OF } from './loop/gh-reads.mts';
import { readMachineConfig } from './machine-config.mts';
import { stateRoot } from './state-dir.mts';

/** Stands for the repository `gh` would use in the working directory. */
export const CWD = 'cwd';
const TOKEN_MS = 3600_000;
const RENEW_BELOW_MS = 20 * 60_000;
const USABLE_ABOVE_MS = 5 * 60_000;
const RETRY_MINT_MS = 5 * 60_000;
const MINT_TIMEOUT_MS = 10_000;
// reads the loop does not make
const MORE_READS = /^(run watch|release (view|list))$/;
// write flags with an attached value (`-XPOST`, `-fkey=v`, `--input=file`), which `isRead` of the loop need not know
const ATTACHED_WRITE = /^(-[^-]*[XfF]|--(method|field|raw-field|input)(=|$))/;

/** `owner/name` of `name`, `github.com/owner/name` or its URL; undefined for another host or shape. */
function slug(text: string): string | undefined {
  const found = /^(?:(?:https?:\/\/)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(text);
  const parts = found?.slice(1);
  return parts?.every((p) => !/^\.+$/.test(p)) ? parts.join('/') : undefined;
}

/** `owner/name` of a git remote on github.com (HTTPS, SSH or scp form). */
export function repoOfRemote(url: string): string | undefined {
  const host =
    /^(?:https?:\/\/(?:[^@/]*@)?github\.com\/|ssh:\/\/(?:[^@/]*@)?(?:ssh\.)?github\.com(?::\d+)?\/|(?:[^@/]*@)?github\.com:)/;
  return host.test(url) ? slug(url.replace(host, '')) : undefined;
}

const flag = (args: string[], long: string, short?: string): string | undefined => {
  for (const [i, arg] of args.entries()) {
    if (arg === long || arg === short) return args[i + 1];
    if (arg.startsWith(`${long}=`)) return arg.slice(long.length + 1);
    if (short && arg.startsWith(short)) return arg.slice(short.length).replace(/^=/, '');
  }
  return undefined;
};

/** The repository an `api` read names in its route or GraphQL query; without one the call keeps the login. */
function apiRepo(args: string[], here: string): string | undefined {
  // a call with a credential of its own is left alone
  if (!isRead(args) || args.some((a) => /authorization:/i.test(a))) return undefined;
  if (args[1] === 'graphql') {
    // `search` and `viewer` would answer for the app: a smaller or another answer
    if (args.some((a) => /^--input|\bmutation\b|\bsearch\s*\(|\bviewer\b/.test(a)))
      return undefined;
    const named = args.flatMap((a) => [...a.matchAll(new RegExp(REPO_OF, 'gm'))]);
    const repos = [...new Set(named.map((m) => `${m[1]}/${m[2]}`))];
    return repos.length === 1 ? slug(repos[0] ?? '') : undefined;
  }
  if (args.some((a) => ATTACHED_WRITE.test(a))) return undefined;
  const route = args
    .map((a) => a.replace(/^(https:\/\/api\.github\.com)?\//, ''))
    .find((a) => a.startsWith('repos/'));
  const named = route && REPO_OF.exec(route);
  if (!named) return undefined;
  const [, owner, name] = named;
  return owner === '{owner}' && name === '{repo}' ? here : slug(`${owner}/${name}`);
}

/** The repository whose token the call reads with (`CWD`: of the working directory); undefined: unchanged. */
export function target(args: string[], env: NodeJS.ProcessEnv): string | undefined {
  if (env.DELIVER_GH_WRAPPER === 'off') return undefined;
  if (env.GH_TOKEN || env.GITHUB_TOKEN || env.GH_ENTERPRISE_TOKEN) return undefined;
  const hosts = [env.GH_HOST, flag(args, '--hostname')];
  if (hosts.some((host) => host && host !== 'github.com')) return undefined;
  const here = env.GH_REPO ? slug(env.GH_REPO) : CWD;
  if (args[0] === 'api') return apiRepo(args, here ?? '') || undefined;
  const command = `${args[0]} ${args[1]}`;
  const reads = isRead(args) ? args[0] !== 'search' : MORE_READS.test(command);
  if (!reads) return undefined;
  const url = args.find((a) => /^https?:\/\//.test(a));
  if (url) return slug(/^https:\/\/github\.com\/[^/]+\/[^/#?]+/.exec(url)?.[0] ?? '');
  const repo = flag(args, '--repo', '-R');
  if (repo !== undefined) return slug(repo);
  const viewed = command === 'repo view' && args.slice(2).find((a) => /^[\w.-]+\/[\w.-]+$/.test(a));
  return viewed ? slug(viewed) : here;
}

/** The cached token of one repository, or when its mint failed. */
export type Held = { token?: string; expires?: number; failed?: number };
export type Store = { read(): Held; write(held: Held): void };

/** The token to read with: the cached one, else a new one; undefined while none is usable (the login reads). */
export async function tokenFor(store: Store, mint: () => Promise<string>, now: number) {
  const held = store.read();
  const left = (held.expires ?? 0) - now;
  if (held.token && left > RENEW_BELOW_MS) return held.token;
  const old = held.token && left > USABLE_ABOVE_MS ? held.token : undefined;
  if (held.failed !== undefined && now - held.failed < RETRY_MINT_MS) return old;
  try {
    const token = await mint();
    store.write({ token, expires: now + TOKEN_MS });
    return token;
  } catch {
    store.write({ ...held, failed: now });
    return old;
  }
}

/** A file only the owner can read, replaced as a whole. */
export function fileStore(file: string): Store {
  return {
    read() {
      try {
        return (JSON.parse(readFileSync(file, 'utf8')) ?? {}) as Held;
      } catch {
        return {};
      }
    },
    write(held) {
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const next = `${file}.${process.pid}`;
      writeFileSync(next, JSON.stringify(held), { mode: 0o600 });
      renameSync(next, file);
    },
  };
}

/** Whether a failed read is worth repeating with the login. */
export const failedWithToken = (code: number | null, stderr: string): boolean =>
  code !== 0 &&
  /HTTP 40[134]|not accessible by integration|rate limit|GraphQL:.*(permission|not accessible|Could not resolve to a)/i.test(
    stderr,
  );

/** The next `gh` on `PATH` after the directory of `shim`, never the shim itself. */
export function realGh(searched: string, shim: string): string | undefined {
  const resolved = (file: string) => {
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile() ? realpathSync(file) : undefined;
    } catch {
      return undefined;
    }
  };
  const self = realpathSync(shim);
  const files = searched
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.join(dir, 'gh'));
  const after = files.slice(files.findIndex((file) => resolved(file) === self) + 1);
  return after.find((file) => ![undefined, self].includes(resolved(file)));
}

function cwdRepo(gh: string): string | undefined {
  const out = (file: string, args: string[]) =>
    spawnSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).stdout?.trim();
  const chosen = out(gh, ['repo', 'set-default', '--view']);
  return chosen ? slug(chosen) : repoOfRemote(out('git', ['remote', 'get-url', 'origin']) ?? '');
}

/** The token of the call and its cache; undefined for a call that keeps the login. */
async function appToken(args: string[], env: NodeJS.ProcessEnv, gh: string) {
  const named = target(args, env);
  if (!named) return undefined;
  const key = appKeyOf(env, readMachineConfig()?.app);
  const repo = key && (named === CWD ? cwdRepo(gh) : named);
  if (!repo) return undefined;
  const file = `${repo.toLowerCase()}.json`;
  const store = fileStore(path.join(stateRoot(env), 'gh-tokens', ...file.split('/')));
  const send: typeof fetch = (url, init) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(MINT_TIMEOUT_MS) });
  const apiUrl = env.DELIVER_APP_API_URL || undefined;
  const token = await tokenFor(store, () => mintReadToken(key, repo, { apiUrl, send }), Date.now());
  return token ? { token, store } : undefined;
}

/** Runs the real `gh`; `held` keeps its output back, else it has the caller's streams. Signals are passed on. */
function run(gh: string, args: string[], env: NodeJS.ProcessEnv, held: boolean) {
  const child = spawn(gh, args, { env, stdio: held ? ['inherit', 'pipe', 'pipe'] : 'inherit' });
  const output: [NodeJS.WriteStream, Buffer][] = [];
  child.stdout?.on('data', (chunk: Buffer) => output.push([process.stdout, chunk]));
  child.stderr?.on('data', (chunk: Buffer) => output.push([process.stderr, chunk]));
  let stopped = false;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const forward = (signal: NodeJS.Signals) => {
    stopped = true;
    child.kill(signal);
  };
  for (const signal of signals) process.on(signal, forward);
  type End = { code: number | null; signal: string | null };
  return new Promise<End & { output: typeof output; stopped: boolean }>((done, fail) => {
    child.on('error', fail);
    child.on('close', (code, signal) => {
      for (const name of signals) process.off(name, forward);
      done({ code, signal, output, stopped });
    });
  });
}

export async function main(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const gh = realGh(env.PATH ?? '', path.resolve(import.meta.dirname, '../bin/gh'));
  if (!gh) {
    console.error('gh wrapper: no other gh on PATH');
    process.exitCode = 127;
    return;
  }
  // a terminal keeps the login: colors, pager and prompts need the streams of the caller
  const app = process.stdout.isTTY
    ? undefined
    : await appToken(args, env, gh).catch(() => undefined);
  let end = app && (await run(gh, args, { ...env, GH_TOKEN: app.token }, true));
  const errors = end?.output.filter(([to]) => to === process.stderr).map(([, chunk]) => chunk);
  const stderr = Buffer.concat(errors ?? []).toString();
  if (end && !end.stopped && failedWithToken(end.code, stderr)) {
    // a revoked token is dropped
    if (/HTTP 401/.test(stderr)) app?.store.write({ failed: Date.now() });
    end = undefined;
  }
  end ??= await run(gh, args, env, false);
  // a reader that left (`| head`) is no error
  process.stdout.on('error', () => {});
  for (const [to, chunk] of end.output) to.write(chunk);
  if (end.signal) process.kill(process.pid, end.signal);
  else process.exitCode = end.code ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  await main(process.argv.slice(2));
