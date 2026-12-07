import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  READ_RENEW_MS,
  READ_RETRY_MS,
  READ_USABLE_MS,
  type AppToken,
  readTokens,
} from '../../../skills/delivery/deliver/scripts/app-token.mts';
import { appReadable } from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { createFakeGh } from '../../helpers/fake-gh';

const GITHUB = path.resolve(
  __dirname,
  '../../../skills/delivery/deliver/scripts/tracker/github.mts',
);

// #1553: the loop's own reads of its repository go through the app's installation token; everything else, and every
// read the token cannot answer, stays with the owner's login.
describe('appReadable', () => {
  const repo = 'Acme/Widget';
  it.each([
    [['api', 'repos/acme/widget/pulls?state=open&base=main&per_page=100', '--paginate', '--slurp']],
    [['api', 'repos/Acme/Widget/issues/12']],
    [['api', '/repos/acme/widget/issues/12/comments?per_page=100', '--paginate', '--slurp']],
    [['api', 'repos/acme/widget/milestones?state=all&per_page=100', '--paginate', '--slurp']],
    [['api', 'repos/acme/widget/compare/main...release/next', '-q', '.ahead_by']],
    [['api', 'repos/acme/widget/pulls/7']],
    [['pr', 'view', '7', '--repo', 'acme/widget', '--json', 'state,mergeable,headRefOid']],
  ])('reads %j with the app', (args) => {
    expect(appReadable(args, repo)).toBe(true);
  });

  it.each([
    [['api', 'user', '--jq', '.login']],
    [['api', '-X', 'POST', 'repos/acme/widget/issues/7/labels', '-f', 'labels[]=x']],
    [['api', 'repos/acme/widget/issues/7/comments', '-f', 'body=x']],
    [['api', '--method=PATCH', 'repos/acme/widget/issues/7']],
    [['api', 'repos/acme/widget/issues/7/sub_issues?per_page=100']],
    [['api', 'repos/acme/widget/issues/7/parent']],
    [['api', 'repos/acme/other/issues/7']],
    [['api', 'repos/acme/widget-two/issues/7']],
    [['api', 'repos/acme/widget/actions/runs?branch=main']],
    [['api', 'repos/acme/widget/rules/branches/main']],
    [['api', 'repos/acme/widget/branches/main/protection/required_status_checks']],
    [['api', 'search/issues?q=repo:acme/widget']],
    [['api', 'graphql', '-f', 'query=query{viewer{login}}']],
    [['pr', 'checks', '7', '--repo', 'acme/widget', '--json', 'name,bucket']],
    [['pr', 'view', '7', '--json', 'state']],
    [['pr', 'view', '7', '--repo', 'acme/widget', '--json', 'statusCheckRollup']],
    [['pr', 'merge', '7', '--repo', 'acme/widget', '--squash']],
    [['repo', 'view', '--json', 'nameWithOwner']],
  ])('reads %j with the login', (args) => {
    expect(appReadable(args, repo)).toBe(false);
  });
});

describe('readTokens', () => {
  const token = (n: number, expiresAt: number): AppToken => ({ token: `t${n}`, expiresAt });
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('gives no token before the first mint finished, then the minted one', async () => {
    let now = 0;
    const mint = vi.fn<() => Promise<AppToken>>(async () => token(1, now + 60 * 60_000));
    const of = readTokens({ appId: '1' }, { mint, now: () => now });
    expect(of('acme/widget')).toBeUndefined();
    await settle();
    expect(of('acme/widget')).toBe('t1');
    expect(of('Acme/Widget')).toBe('t1');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('renews below 20 minutes left and hands out nothing in the last 5 minutes', async () => {
    let now = 0;
    let n = 0;
    let fail = false;
    const mint = vi.fn<() => Promise<AppToken>>(async () => {
      if (fail) throw new Error('down');
      return token(++n, now + 60 * 60_000);
    });
    const of = readTokens({ appId: '1' }, { mint, now: () => now });
    of('acme/widget');
    await settle();
    now = 60 * 60_000 - READ_RENEW_MS + 1;
    // still valid while the renewal runs
    expect(of('acme/widget')).toBe('t1');
    expect(mint).toHaveBeenCalledTimes(2);
    await settle();
    expect(of('acme/widget')).toBe('t2');
    // the next renewal fails: the old token is handed out until 5 minutes before it expires
    fail = true;
    now += 60 * 60_000 - READ_RENEW_MS + 1;
    expect(of('acme/widget')).toBe('t2');
    await settle();
    now += READ_RENEW_MS - READ_USABLE_MS;
    expect(of('acme/widget')).toBeUndefined();
  });

  it('keeps no expired token and retries a failed mint only after 5 minutes', async () => {
    let now = 0;
    const errors: string[] = [];
    const mint = vi.fn<() => Promise<AppToken>>(async () => {
      throw new Error('HTTP 404');
    });
    const of = readTokens(
      { appId: '1' },
      { mint, now: () => now, onError: (repo, e) => errors.push(`${repo}: ${e.message}`) },
    );
    expect(of('acme/widget')).toBeUndefined();
    await settle();
    expect(errors).toEqual(['acme/widget: HTTP 404']);
    now = READ_RETRY_MS - 1;
    expect(of('acme/widget')).toBeUndefined();
    expect(mint).toHaveBeenCalledTimes(1);
    now = READ_RETRY_MS;
    of('acme/widget');
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('holds one token per repository', async () => {
    const mint = vi.fn<(settings: unknown, repo: string) => Promise<AppToken>>(async (_, repo) => ({
      token: repo,
      expiresAt: 1e12,
    }));
    const of = readTokens({ appId: '1' }, { mint, now: () => 0 });
    of('acme/a');
    of('acme/b');
    await settle();
    expect([of('acme/a'), of('acme/b')]).toEqual(['acme/a', 'acme/b']);
  });
});

describe('github tracker with a read token', () => {
  let dir: string;
  // the fake answers milestones with the token only when `appWorks`, and records the token of every call
  const handler = `(call) => {
    const fs = require('fs');
    const sc = JSON.parse(fs.readFileSync(process.env.SCENARIO, 'utf8'));
    fs.appendFileSync(process.env.TOKENS, JSON.stringify({ args: call.args, token: process.env.GH_TOKEN || null }) + '\\n');
    if (call.args[0] === 'api' && call.args[1] === 'user') return { rest: 'owner' };
    if (process.env.GH_TOKEN && !sc.appWorks) throw new Error('HTTP 403: Resource not accessible by integration');
    return { rest: [[{ number: 1, title: 'M1', html_url: 'u' }]] };
  }`;
  const setup = async (appWorks: boolean) => {
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify({ appWorks }));
    const fake = createFakeGh(dir, handler);
    const env = {
      ...fake.env(process.env),
      SCENARIO: path.join(dir, 'scenario.json'),
      TOKENS: path.join(dir, 'tokens.jsonl'),
      GH_TOKEN: '',
    };
    for (const [k, v] of Object.entries(env)) if (v !== undefined) vi.stubEnv(k, v);
    const mod = await import(GITHUB);
    const logs: string[] = [];
    const tracker = mod.create({
      cwd: dir,
      repo: 'acme/widget',
      base: 'main',
      selection: { milestone: 'M1' },
      trustAuthors: false,
      log: (t: string) => logs.push(t),
      readToken: (repo: string) => (repo === 'acme/widget' ? 'app-token' : undefined),
    });
    const tokens = () =>
      readFileSync(path.join(dir, 'tokens.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { args: string[]; token: string | null });
    return { tracker, logs, tokens };
  };
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'app-reads-'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads the milestones with the token', async () => {
    const { tracker, tokens } = await setup(true);
    expect(tracker.milestones('acme/widget')[0]?.title).toBe('M1');
    const call = tokens().find((c) => c.args[1]?.includes('/milestones'));
    expect(call?.token).toBe('app-token');
  });

  it('asks the login again when the token fails, and logs that once', async () => {
    const { tracker, logs, tokens } = await setup(false);
    expect(tracker.milestones('acme/widget')[0]?.title).toBe('M1');
    const calls = tokens().filter((c) => c.args[1]?.includes('/milestones'));
    expect(calls.map((c) => c.token)).toEqual(['app-token', null]);
    expect(logs.filter((l) => l.includes('read with the app token failed'))).toHaveLength(1);
  });
});
