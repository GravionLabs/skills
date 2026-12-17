// The installation token of the GitHub App for the loop's reads (#1825): limited to the run's repository and to the
// read permissions the installation grants. The key signs one JWT; neither it, the JWT nor a token is printed, stored
// or handed to a session (`worker-env.mts` hides the settings). Writes stay with the login.
import { execSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The read permissions a token asks for, of those the installation grants. */
const READS = ['contents', 'issues', 'pull_requests', 'metadata', 'checks', 'statuses', 'actions'];
/** A token lasts one hour: it is renewed after 50 minutes; a mint waits a minute after the last one. */
export const RENEW_MS = 50 * 60_000;
export const MINT_GAP_MS = 60_000;

export type AppKey = { appId: string; keyFile?: string; keyCommand?: string };
type Log = (text: string) => void;
/** The token of a run's reads; undefined while none is held (the read goes with the login). */
export type AppReads = { token(stale?: boolean): Promise<string | undefined>; denied: Set<string> };

/** The app of the environment (`DELIVER_APP_*`), else the `app` of the machine config; undefined without an app id. */
export function appKeyOf(env: NodeJS.ProcessEnv, app?: unknown, home = os.homedir()) {
  const { appId, keyFile, keyCommand } = env.DELIVER_APP_ID
    ? {
        appId: env.DELIVER_APP_ID,
        keyFile: env.DELIVER_APP_KEY_FILE,
        keyCommand: env.DELIVER_APP_KEY_COMMAND,
      }
    : ((app ?? {}) as Record<string, string | undefined>);
  if (!appId) return undefined;
  const file = keyFile?.startsWith('~/') ? path.join(home, keyFile.slice(2)) : keyFile;
  return { appId: String(appId), keyFile: file, keyCommand } as AppKey;
}

/** Mints a read token for `repo` (`owner/name`); an error names the step that failed, never the key or a token. */
export async function mintReadToken(
  key: AppKey,
  repo: string,
  { send = fetch, apiUrl = 'https://api.github.com', now = Date.now() } = {},
): Promise<string> {
  let jwt: string;
  try {
    const pem = key.keyFile
      ? readFileSync(key.keyFile, 'utf8')
      : execSync(key.keyCommand ?? 'false', { encoding: 'utf8', stdio: 'pipe' });
    const s = Math.floor(now / 1000);
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: s - 60, exp: s + 540, iss: key.appId })}`;
    jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(pem, 'base64url')}`;
  } catch {
    throw new Error('the app key cannot be read or signed with');
  }
  const call = async (method: string, route: string, body?: object) => {
    const headers = { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json' };
    const init = { method, headers, body: body && JSON.stringify(body) };
    const answer = await send(`${apiUrl}${route}`, init);
    if (!answer.ok) throw new Error(`${method} ${route}: HTTP ${answer.status}`);
    // the message of a parse error quotes the body, which can hold the token
    return (await answer.json().catch(() => ({}))) as Record<string, unknown>;
  };
  const installation = await call('GET', `/repos/${repo}/installation`);
  const granted = (installation.permissions ?? {}) as Record<string, string>;
  const permissions = Object.fromEntries(READS.filter((p) => p in granted).map((p) => [p, 'read']));
  const route = `/app/installations/${installation.id}/access_tokens`;
  const created = await call('POST', route, { repositories: [repo.split('/')[1]], permissions });
  if (typeof created.token !== 'string') throw new Error(`POST ${route}: no token in the answer`);
  return created.token;
}

/**
 * The token of a run's reads: minted on first use, again after `RENEW_MS` or when a 401 calls it `stale`, never twice
 * within `MINT_GAP_MS`. A failed mint says so in one line; a token older than one hour is not handed out.
 */
export function appReads(mint: () => Promise<string>, now: () => number, log: Log): AppReads {
  let held: { token: string; at: number } | undefined;
  let tried = -Infinity;
  let pending: Promise<void> | undefined;
  return {
    denied: new Set(),
    async token(stale = false) {
      const at = now();
      if ((!held || stale || at - held.at >= RENEW_MS) && at - tried >= MINT_GAP_MS) {
        tried = at;
        pending ??= mint()
          .then((token) => void (held = { token, at }))
          .catch((error: Error) =>
            log(`gh: no GitHub App token (${error.message}): reads with the login`),
          )
          .finally(() => (pending = undefined));
      }
      await pending;
      return held && now() - held.at < 3600_000 ? held.token : undefined;
    },
  };
}
