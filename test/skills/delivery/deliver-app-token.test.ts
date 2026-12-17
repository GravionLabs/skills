// deliver: the reads of the loop with the installation token of the GitHub App (#1825): the mint of
// `scripts/loop/app-token.mts` against a fake GitHub, its renewal on the fake clock, and `ghCaller` sending reads of the
// run's repository with the token and writes with the login.
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appKeyOf,
  appReads,
  mintReadToken,
} from '../../../skills/delivery/deliver/scripts/loop/app-token.mts';
import {
  addCount,
  ghBudget,
  ghCaller,
  type GhRun,
  noCounts,
} from '../../../skills/delivery/deliver/scripts/loop/github.mts';

const TOKEN = 'ghs_installationToken0123456789';
let dir: string;
let keyFile: string;
let publicKey: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'app-token-'));
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  keyFile = path.join(dir, 'app.pem');
  writeFileSync(keyFile, pair.privateKey.export({ type: 'pkcs1', format: 'pem' }));
  publicKey = String(pair.publicKey.export({ type: 'spki', format: 'pem' }));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A GitHub that answers the installation of the repository and records every request. */
function fakeGitHub(granted: Record<string, string>, status = 201) {
  const requests: { method: string; url: string; auth: string; body?: unknown }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization!;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method: init.method!, url, auth, body });
    const answer = url.endsWith('/installation')
      ? { id: 77, permissions: granted }
      : { token: TOKEN, expires_at: '2026-12-17T10:00:00Z' };
    return new Response(JSON.stringify(answer), {
      status: url.endsWith('/installation') ? 200 : status,
    });
  }) as typeof fetch;
  return { send, requests };
}

describe('mintReadToken', () => {
  const now = Date.parse('2026-12-17T09:00:00Z');

  it.each([
    [
      'only what the installation grants',
      {
        issues: 'write',
        contents: 'write',
        pull_requests: 'write',
        metadata: 'read',
        administration: 'write',
      },
      { contents: 'read', issues: 'read', pull_requests: 'read', metadata: 'read' },
    ],
    [
      'checks, statuses and actions once granted',
      { issues: 'write', metadata: 'read', checks: 'read', statuses: 'read', actions: 'write' },
      { issues: 'read', metadata: 'read', checks: 'read', statuses: 'read', actions: 'read' },
    ],
  ])('asks for the run repository and read permissions only: %s', async (_, granted, asked) => {
    const github = fakeGitHub(granted);
    const token = await mintReadToken({ appId: '42', keyFile }, 'o/r', {
      send: github.send,
      apiUrl: 'https://api.test',
      now,
    });
    expect(token).toBe(TOKEN);
    expect(github.requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET https://api.test/repos/o/r/installation',
      'POST https://api.test/app/installations/77/access_tokens',
    ]);
    expect(github.requests[1]!.body).toEqual({ repositories: ['r'], permissions: asked });
    // the JWT is signed with the app key, issued by the app and valid for less than ten minutes
    const [head, claims, signature] = github.requests[0]!.auth.replace('Bearer ', '').split('.');
    const verify = createVerify('RSA-SHA256').update(`${head}.${claims}`);
    expect(verify.verify(publicKey, signature!, 'base64url')).toBe(true);
    const { iss, iat, exp } = JSON.parse(Buffer.from(claims!, 'base64url').toString());
    expect({ iss, iat, exp }).toEqual({ iss: '42', iat: now / 1000 - 60, exp: now / 1000 + 540 });
  });

  it('says which step failed, never the key, the JWT or a token', async () => {
    await expect(
      mintReadToken({ appId: '42', keyFile: path.join(dir, 'none.pem') }, 'o/r'),
    ).rejects.toThrow(/^the app key cannot be read or signed with$/);
    const refused = fakeGitHub({ issues: 'write' }, 500);
    const error = await mintReadToken({ appId: '42', keyFile }, 'o/r', {
      send: refused.send,
      apiUrl: 'https://api.test',
    }).catch((e: Error) => e);
    expect((error as Error).message).toBe('POST /app/installations/77/access_tokens: HTTP 500');
  });
});

describe('appKeyOf', () => {
  it.each([
    [
      { DELIVER_APP_ID: '1', DELIVER_APP_KEY_FILE: '/k.pem' },
      { appId: 2, keyFile: '/m.pem' },
      { appId: '1', keyFile: '/k.pem' },
    ],
    [{}, { appId: 2, keyFile: '~/m.pem' }, { appId: '2', keyFile: '/home/u/m.pem' }],
    [{}, { appId: 2, keyCommand: 'pass app' }, { appId: '2', keyCommand: 'pass app' }],
    [{}, undefined, undefined],
  ])('env %j, machine app %j: %j', (env, app, key) => {
    const found = appKeyOf(env, app, '/home/u');
    expect(found && JSON.parse(JSON.stringify(found))).toEqual(key);
  });
});

describe('appReads', () => {
  it('mints once, again after 50 minutes or when stale, never twice within a minute', async () => {
    let now = 0;
    let minted = 0;
    const reads = appReads(
      async () => `t${++minted}`,
      () => now,
      () => {},
    );
    expect(await reads.token()).toBe('t1');
    now = 49 * 60_000;
    expect(await reads.token()).toBe('t1');
    now = 50 * 60_000;
    expect(await reads.token()).toBe('t2');
    now += 30_000;
    // a 401 half a minute after the last mint: no new mint yet
    expect(await reads.token(true)).toBe('t2');
    now += 30_000;
    expect(await reads.token(true)).toBe('t3');
    expect(minted).toBe(3);
  });

  it('a failed mint says so in one line, is not tried again within a minute and hands out no token', async () => {
    let now = 0;
    let calls = 0;
    const lines: string[] = [];
    const reads = appReads(
      async () => {
        calls++;
        throw new Error('GET /repos/o/r/installation: HTTP 404');
      },
      () => now,
      (line) => lines.push(line),
    );
    expect(await reads.token()).toBeUndefined();
    now = 59_000;
    expect(await reads.token()).toBeUndefined();
    expect(calls).toBe(1);
    expect(lines).toEqual([
      'gh: no GitHub App token (GET /repos/o/r/installation: HTTP 404): reads with the login',
    ]);
  });
});

const failure = (stderr: string) => Object.assign(new Error('gh failed'), { stderr });

/** A `gh` that answers from a queue and records the arguments and the token of every call. */
function fakeGh(answers: (string | Error)[]) {
  const calls: { args: string[]; token?: string }[] = [];
  const gh: GhRun = async (args, env) => {
    calls.push({ args, ...(env?.GH_TOKEN && { token: env.GH_TOKEN }) });
    const answer = answers.shift() ?? '{}';
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { gh, calls };
}

describe('ghCaller with the token of the GitHub App', () => {
  /** A caller of `o/r` whose app hands out `t1`, then `t2`…; its log lines, counts and mints. */
  function caller(answers: (string | Error)[]) {
    const fake = fakeGh(answers);
    const lines: string[] = [];
    const counts = noCounts();
    let minted = 0;
    let now = 0;
    const app = appReads(
      async () => `${TOKEN}-${++minted}`,
      () => now,
      () => {},
    );
    const call = ghCaller({
      repo: 'O/R',
      app,
      gh: fake.gh,
      budget: ghBudget((kind, route, token) => addCount(counts, kind, route, token)),
      log: (line) => lines.push(line),
      sleep: async (ms) => void (now += ms),
      now: () => now,
    });
    return { call, ...fake, lines, counts, tick: (ms: number) => void (now += ms) };
  }

  it('sends a read of the repository with the token, a write and a read elsewhere with the login', async () => {
    const { call, calls, counts } = caller([]);
    await call('api', 'repos/o/r/issues/12');
    await call('pr', 'view', '12', '--repo', 'o/r', '--json', 'state');
    await call('api', '-X', 'POST', 'repos/o/r/issues/12/labels', '-f', 'labels[]=x');
    await call('api', 'repos/o/other/issues/3');
    await call('api', 'user', '--jq', '.login');
    expect(calls.map((c) => c.token)).toEqual([
      `${TOKEN}-1`,
      `${TOKEN}-1`,
      undefined,
      undefined,
      undefined,
    ]);
    expect(counts.byToken).toEqual({
      app: { calls: 2, notModified: 0, limitWaits: 0 },
      login: { calls: 3, notModified: 0, limitWaits: 0 },
    });
  });

  it('a route the app may not read goes to the login for good, with one line; other routes stay with the app', async () => {
    const denied = failure('gh: Resource not accessible by integration (HTTP 403)');
    const { call, calls, lines } = caller([denied, '{}', '{}', '{}']);
    const checks = (sha: string) => [
      'api',
      `repos/o/r/commits/${sha}/check-runs?filter=all`,
      '--paginate',
      '--slurp',
    ];
    await call(...checks('abc'));
    await call(...checks('def'));
    await call('api', 'repos/o/r/issues/12');
    expect(calls.map((c) => c.token)).toEqual([`${TOKEN}-1`, undefined, undefined, `${TOKEN}-1`]);
    expect(lines).toEqual([
      'gh: the GitHub App lacks checks read permission for repos/{repo}/commits/*/check-runs: login reads it',
    ]);
  });

  it('waits for the reset of the app quota on a rate limit and repeats a 5xx, both with the app token', async () => {
    const reset = { resources: { core: { remaining: 0, reset: 120 } } };
    const { call, calls, lines } = caller([
      failure('gh: API rate limit exceeded (HTTP 403)'),
      JSON.stringify(reset),
      failure('gh: HTTP 502: Bad Gateway'),
      '{"ok":1}',
    ]);
    expect(await call('api', 'repos/o/r/issues/12')).toBe('{"ok":1}');
    expect(calls.map((c) => [c.args[1], c.token])).toEqual([
      ['repos/o/r/issues/12', `${TOKEN}-1`],
      ['rate_limit', `${TOKEN}-1`],
      ['repos/o/r/issues/12', `${TOKEN}-1`],
      ['repos/o/r/issues/12', `${TOKEN}-1`],
    ]);
    expect(lines[0]).toBe('gh api: core rate limit, waits 120 s');
  });

  it('renews the token after a 401 and reads with the login after a second one', async () => {
    const unauthorized = failure('gh: Bad credentials (HTTP 401)');
    const { call, calls, tick } = caller(['{}', unauthorized, '{}', unauthorized, unauthorized]);
    await call('api', 'repos/o/r/issues/1');
    tick(120_000);
    await call('api', 'repos/o/r/issues/2');
    tick(120_000);
    await call('api', 'repos/o/r/issues/3');
    expect(calls.map((c) => c.token)).toEqual([
      `${TOKEN}-1`,
      `${TOKEN}-1`,
      `${TOKEN}-2`,
      `${TOKEN}-2`,
      `${TOKEN}-3`,
      undefined,
    ]);
  });

  it('never names a token in a log line or an error', async () => {
    const answers = [
      failure('gh: Resource not accessible by integration (HTTP 403)'),
      failure('gh: HTTP 502'),
      failure('gh: HTTP 502'),
      failure('gh: HTTP 502'),
      failure('gh: HTTP 502'),
      failure('gh: HTTP 404: Not Found'),
    ];
    const { call, lines } = caller(answers);
    const errors = [
      await call('api', 'repos/o/r/actions/runs?head_sha=abc').catch((e: Error) => e),
      await call('api', 'repos/o/r/issues/1').catch((e: Error) => e),
    ];
    expect(lines.length).toBeGreaterThan(0);
    expect(
      JSON.stringify([lines, errors.map((e) => [String(e), (e as { stderr?: string }).stderr])]),
    ).not.toContain(TOKEN);
  });
});
