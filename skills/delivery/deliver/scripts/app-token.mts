// Installation tokens of a GitHub App for the sessions of the loop. A token is limited to one repository,
// carries only the permissions asked for and expires after one hour. The private key is read from a file
// or from a command of the user's environment; it is used to sign one JWT and is never printed or stored.
import { execSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adoptLegacyEnv } from './legacy.mts';

/**
 * `APP_PERMISSIONS` without `workflows`: asked for when an installation does not grant `workflows` yet (#1758). A
 * workflow commit of such a token is refused at the push and ends in the `workflow-push` hand-over.
 */
export const APP_PERMISSIONS_WITHOUT_WORKFLOWS = {
  contents: 'write',
  pull_requests: 'write',
  issues: 'write',
};
/** Contents, pull requests, issues and workflows (a session pushes `.github/workflows/` changes). No `administration`. */
export const APP_PERMISSIONS = { ...APP_PERMISSIONS_WITHOUT_WORKFLOWS, workflows: 'write' };

/**
 * `commandDir`: the working directory of the key command, default the one of the process. `from`: where the settings
 * came from, for the run log.
 */
export type AppSettings = {
  appId: string;
  keyFile?: string;
  keyCommand?: string;
  commandDir?: string;
  from?: 'environment' | 'machine config';
};
/** The part of the machine config `appSettings` reads: its file (for errors) and its `app`. */
export type MachineApp = { file: string; app?: unknown };
export type AppToken = { token: string; expiresAt: number };

const APP_KEYS = ['appId', 'keyFile', 'keyCommand'];

/** Seconds before each repeat of a read that failed for a passing reason (#1617), times `DELIVER_TICK_MS`. */
export const REPEAT_PAUSES = [5, 15, 30];

/** A mint call that GitHub answered with an error status. */
export class MintError extends Error {
  override name = 'MintError';
  readonly status: number;
  readonly rateLimited: boolean;
  constructor(message: string, status: number, rateLimited: boolean) {
    super(message);
    this.status = status;
    this.rateLimited = rateLimited;
  }
}

/**
 * The app settings: of the environment when any of its variables is set (a half-set configuration is an error), else
 * the `app` of the machine config (`{ appId, keyFile | keyCommand }`, a `keyFile` with `~/` below `home`), else nothing.
 */
export function appSettings(
  source: NodeJS.ProcessEnv = process.env,
  machine?: MachineApp,
  home: string = os.homedir(),
): AppSettings | undefined {
  const env = { ...source };
  adoptLegacyEnv(env);
  const appId = env.DELIVER_APP_ID;
  const keyFile = env.DELIVER_APP_KEY_FILE;
  const keyCommand = env.DELIVER_APP_KEY_COMMAND;
  if (!appId && !keyFile && !keyCommand) return machineApp(machine, home);
  if (!appId) throw new Error('DELIVER_APP_ID is missing');
  if (!keyFile === !keyCommand)
    throw new Error('set exactly one of DELIVER_APP_KEY_FILE or DELIVER_APP_KEY_COMMAND');
  return { appId, keyFile, keyCommand, from: 'environment' };
}

/** The `app` of the machine config, else nothing; a wrong shape is an error that names the file. */
function machineApp(machine: MachineApp | undefined, home: string): AppSettings | undefined {
  if (!machine || machine.app === undefined) return undefined;
  const { file, app } = machine;
  const wrong = (why: string) =>
    new Error(`${file}: "app" ${why} (an object with appId and keyFile or keyCommand)`);
  if (!app || typeof app !== 'object' || Array.isArray(app)) throw wrong('is no object');
  const value = app as Record<string, unknown>;
  const unknown = Object.keys(value).find((key) => !APP_KEYS.includes(key));
  if (unknown !== undefined) throw wrong(`has the unknown key "${unknown}"`);
  const appId = typeof value.appId === 'number' ? String(value.appId) : value.appId;
  if (typeof appId !== 'string' || !appId) throw wrong('has no appId');
  const text = (key: 'keyFile' | 'keyCommand') => {
    const v = value[key];
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !v) throw wrong(`has an empty or non-text ${key}`);
    return v;
  };
  const keyFile = text('keyFile');
  const keyCommand = text('keyCommand');
  if (!keyFile === !keyCommand) throw wrong('needs exactly one of keyFile or keyCommand');
  return {
    appId,
    keyFile: keyFile?.startsWith('~/') ? path.join(home, keyFile.slice(2)) : keyFile,
    keyCommand,
    from: 'machine config',
  };
}

const base64url = (value: string): string => Buffer.from(value).toString('base64url');

/** The JWT that authenticates as the app (RS256, valid for 9 minutes, issued 60 s in the past for clock skew). */
export function appJwt(appId: string, privateKey: string, now = Date.now()): string {
  const seconds = Math.floor(now / 1000);
  const head = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: appId }));
  const signature = createSign('RSA-SHA256')
    .update(`${head}.${claims}`)
    .sign(privateKey, 'base64url');
  return `${head}.${claims}.${signature}`;
}

function readKey(settings: AppSettings): string {
  const key = settings.keyFile
    ? readFileSync(settings.keyFile, 'utf8')
    : execSync(settings.keyCommand!, {
        cwd: settings.commandDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 1024 * 1024,
      });
  if (!key.includes('PRIVATE KEY')) throw new Error('the app key is not a PEM private key');
  return key;
}

/** A 429, or a 403 that names a rate limit in its headers or message (the primary and the secondary limit). */
async function isRateLimit(response: Response): Promise<boolean> {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  const { headers } = response;
  if (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')) return true;
  return /rate limit/i.test(await response.text().catch(() => ''));
}

/** Waits `seconds` (times DELIVER_TICK_MS) in slices of one second; false when the stop request ended it. */
async function pause(seconds: number, stopped: () => boolean): Promise<boolean> {
  const tick = Number(process.env.DELIVER_TICK_MS ?? 1000);
  for (let second = 0; second < seconds && !stopped(); second++)
    await new Promise((done) => setTimeout(done, tick));
  return !stopped();
}

/** The answer of `send`, repeated after no answer or HTTP 5xx; the last answer or error when the repeats are used up. */
async function repeated(
  what: string,
  send: () => Promise<Response>,
  log: (text: string) => void,
  stopped: () => boolean,
): Promise<Response> {
  for (let repeats = 0; ; repeats++) {
    const seconds = REPEAT_PAUSES[repeats];
    let reason: string;
    try {
      const response = await send();
      if (response.status < 500) return response;
      reason = `HTTP ${response.status}`;
      if (seconds === undefined) {
        log(`${what} failed after ${repeats + 1} attempts: ${reason}`);
        return response;
      }
    } catch (error) {
      reason = (error as Error).message;
      if (seconds === undefined) {
        log(`${what} failed after ${repeats + 1} attempts: ${reason}`);
        throw error;
      }
    }
    log(`${what} failed (${reason}): repeats in ${seconds} s`);
    if (!(await pause(seconds, stopped)))
      throw new Error('stopped during the pause before a repeat');
  }
}

/**
 * Mints an installation token for `repo` (`owner/name`). A request without an answer or with HTTP 5xx is repeated
 * (`REPEAT_PAUSES`): it creates nothing a person sees. `stopped`: a stop request ends the pause. Errors never contain the key or a token.
 */
export async function mintToken(
  settings: AppSettings,
  repo: string,
  apiUrl = process.env.DELIVER_APP_API_URL ?? 'https://api.github.com',
  log: (text: string) => void = (text) => void process.stderr.write(`${text}\n`),
  stopped: () => boolean = () => false,
): Promise<AppToken> {
  let jwt: string;
  try {
    jwt = appJwt(settings.appId, readKey(settings));
  } catch (error) {
    // the message of a failed command can quote its output: say only what failed
    throw new Error(
      settings.keyFile
        ? `cannot sign with the app key file: ${(error as NodeJS.ErrnoException).code ?? 'invalid key'}`
        : 'the app key command failed or gave no usable key',
    );
  }
  const call = async (method: string, route: string, body?: unknown) => {
    const what = `GitHub ${method} ${route}`;
    const send = () =>
      fetch(`${apiUrl}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    const response = await repeated(what, send, log, stopped);
    if (!response.ok)
      throw new MintError(
        `${what}: HTTP ${response.status}`,
        response.status,
        await isRateLimit(response),
      );
    try {
      return (await response.json()) as Record<string, unknown>;
    } catch {
      // the message of a parse error quotes the body, which can hold the token
      throw new Error(`${what}: unreadable response`);
    }
  };
  const installation = await call('GET', `/repos/${repo}/installation`);
  const route = `/app/installations/${installation.id}/access_tokens`;
  const ask = (permissions: Record<string, string>) =>
    call('POST', route, { repositories: [repo.split('/')[1]], permissions });
  let created: Record<string, unknown>;
  try {
    created = await ask(APP_PERMISSIONS);
  } catch (error) {
    // GitHub answers 422 when the installation does not grant a permission asked for: the App or its installation
    // lacks `workflows` (not granted, or the new permission not accepted yet). The loop works on without it (#1758).
    // Another 422 (a repository the installation cannot reach) fails again without `workflows` and is thrown.
    if (!(error instanceof MintError) || error.status !== 422) throw error;
    created = await ask(APP_PERMISSIONS_WITHOUT_WORKFLOWS);
    log(
      `${repo}: the installation of the GitHub App does not grant workflows: the token has no workflows permission, ` +
        'a workflow change is handed over',
    );
  }
  return { token: String(created.token), expiresAt: Date.parse(String(created.expires_at)) };
}

/** Hands out a token and mints a new one when less than `minimumMs` of the current one is left. */
export function tokenSource(
  settings: AppSettings,
  repo: string,
  minimumMs: number,
  mint: typeof mintToken = mintToken,
): { current(now?: number): Promise<{ token: string; renewed: boolean }> } {
  let held: AppToken | undefined;
  return {
    async current(now = Date.now()) {
      if (held && held.expiresAt - now >= minimumMs) return { token: held.token, renewed: false };
      held = await mint(settings, repo);
      return { token: held.token, renewed: true };
    },
  };
}

/**
 * One `tokenSource` per repository (`owner/name`, case-insensitive as GitHub reads it), made on first use: an
 * installation token is limited to one repository, so an Objective run mints one for each repository it works on. A
 * failed mint concerns the caller's repository only and is tried again at the next call.
 */
export function tokenSources(
  settings: AppSettings,
  minimumMs: number,
  mint: typeof mintToken = mintToken,
): (repo: string) => ReturnType<typeof tokenSource> {
  const sources = new Map<string, ReturnType<typeof tokenSource>>();
  return (repo) => {
    const key = repo.toLowerCase();
    let source = sources.get(key);
    if (!source) sources.set(key, (source = tokenSource(settings, repo, minimumMs, mint)));
    return source;
  };
}

/** A read token is renewed when less than this is left, and handed out only while more than `READ_USABLE_MS` is left. */
export const READ_RENEW_MS = 20 * 60_000;
export const READ_USABLE_MS = 5 * 60_000;
/** After a failed mint the next one waits this long. */
export const READ_RETRY_MS = 5 * 60_000;

/**
 * The installation token for the loop's own reads (#1553), synchronous for the synchronous tracker: the token of
 * `repo` when one is valid, else nothing (the caller reads with the owner's login). A token is minted in the
 * background on first use and renewed when less than `READ_RENEW_MS` is left; a failed mint is reported once per
 * failure to `onError` and tried again after `READ_RETRY_MS`. It never throws.
 */
export function readTokens(
  settings: AppSettings,
  {
    mint = mintToken,
    now = Date.now,
    onError,
  }: {
    mint?: (settings: AppSettings, repo: string) => Promise<AppToken>;
    now?: () => number;
    onError?: (repo: string, error: Error) => void;
  } = {},
): (repo: string) => string | undefined {
  type Held = { token?: AppToken; pending?: boolean; failedAt?: number };
  const held = new Map<string, Held>();
  return (repo) => {
    const key = repo.toLowerCase();
    let entry = held.get(key);
    if (!entry) held.set(key, (entry = {}));
    const at = now();
    const left = entry.token ? entry.token.expiresAt - at : -1;
    const retry = entry.failedAt === undefined || at - entry.failedAt >= READ_RETRY_MS;
    if (left < READ_RENEW_MS && !entry.pending && retry) {
      const own = entry;
      own.pending = true;
      mint(settings, repo).then(
        (token) => {
          own.token = token;
          own.failedAt = undefined;
          own.pending = false;
        },
        (error: unknown) => {
          own.failedAt = now();
          own.pending = false;
          onError?.(repo, error instanceof Error ? error : new Error(String(error)));
        },
      );
    }
    return entry.token && left > READ_USABLE_MS ? entry.token.token : undefined;
  };
}
