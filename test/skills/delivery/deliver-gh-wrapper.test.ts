// deliver: the opt-in `gh` wrapper (#1565): the decision and the token cache of `scripts/gh-wrapper.mts`, and `bin/gh`
// linked in front of a fake `gh`, with a fake GitHub that mints the token.
import { execFile, execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CWD,
  failedWithToken,
  fileStore,
  type Held,
  realGh,
  repoOfRemote,
  target,
  tokenFor,
} from '../../../skills/delivery/deliver/scripts/gh-wrapper.mts';
import { createFakeGh } from '../../helpers/fake-gh';

const SHIM = path.resolve(__dirname, '../../../skills/delivery/deliver/bin/gh');
let root: string;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'gh-wrapper-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('which calls read with the app', () => {
  it.each([
    ['api repos/o/r/pulls?state=open', 'o/r'],
    ['api /repos/o/r/issues/1', 'o/r'],
    ['api https://api.github.com/repos/o/r', 'o/r'],
    ['api repos/{owner}/{repo}/pulls', CWD],
    ['api graphql -f query=query{repository(owner:"o",name:"r"){id}}', 'o/r'],
    ['pr checks 12', CWD],
    ['pr view 12', CWD],
    ['pr view https://github.com/a/b/pull/3', 'a/b'],
    ['issue list --repo=a/b', 'a/b'],
    ['run watch 5 -R a/b', 'a/b'],
    ['release view v1 -Ra/b', 'a/b'],
    ['release list', CWD],
    ['repo view a/b', 'a/b'],
  ])('%s reads %s', (call, repo) => {
    expect(target(call.split(' '), {})).toBe(repo);
  });

  it.each([
    'pr merge 12',
    'issue edit 12 --add-label ready',
    'api -X POST repos/o/r/issues',
    'api -XDELETE repos/o/r/git/refs/heads/x',
    'api repos/o/r/issues -ftitle=x',
    'api repos/o/r/issues --input=body.json',
    'api graphql -f query=mutation{addStar(input:{}){clientMutationId}}',
    'api graphql -f query=query{viewer{login}}',
    'api graphql -f query=query{search(query:"x",type:ISSUE){issueCount}}',
    'api user',
    'api rate_limit',
    'auth status',
    'search issues bug',
    'release create v1',
    'pr view https://ghe.example/a/b/pull/3',
    'pr list -R ghe.example/a/b',
    'api --hostname ghe.example repos/o/r',
  ])('%s keeps the login', (call) => {
    expect(target(call.split(' '), {})).toBeUndefined();
  });

  it.each([
    { GH_TOKEN: 'x' },
    { GITHUB_TOKEN: 'x' },
    { GH_ENTERPRISE_TOKEN: 'x' },
    { DELIVER_GH_WRAPPER: 'off' },
    { GH_HOST: 'ghe.example' },
  ])('passes through with %j', (env) => {
    expect(target(['pr', 'view', '12'], env)).toBeUndefined();
  });

  it('takes GH_REPO for the working directory', () => {
    expect(target(['pr', 'list'], { GH_REPO: 'a/b' })).toBe('a/b');
  });

  it.each([
    ['https://github.com/o/r.git', 'o/r'],
    ['git@github.com:o/r.git', 'o/r'],
    ['ssh://git@ssh.github.com:443/o/r', 'o/r'],
    ['git@gitlab.com:o/r.git', undefined],
    ['/srv/o/r', undefined],
  ])('reads the remote %s as %s', (url, repo) => {
    expect(repoOfRemote(url)).toBe(repo);
  });

  it.each([
    [1, 'gh: Not Found (HTTP 404)', true],
    [1, 'gh: Resource not accessible by integration (HTTP 403)', true],
    [1, 'GraphQL: API rate limit already exceeded for installation', true],
    [1, 'some checks were not successful', false],
    [0, 'HTTP 404', false],
  ])('exit %i with %j repeats: %s', (code, stderr, repeats) => {
    expect(failedWithToken(code, stderr)).toBe(repeats);
  });
});

describe('the token cache', () => {
  const minute = 60_000;
  const held = (start: Held) => {
    let value = start;
    return { read: () => value, write: (next: Held) => void (value = next) };
  };
  const mint = (answer: string | undefined) => {
    const calls = { n: 0 };
    const run = async () => {
      calls.n++;
      if (!answer) throw new Error('no');
      return answer;
    };
    return { calls, run };
  };

  it.each([
    ['reuses a token with more than 20 minutes left', 21, 'new', 'old', 0],
    ['mints below 20 minutes', 19, 'new', 'new', 1],
    ['keeps the old token over 5 minutes when the mint fails', 6, undefined, 'old', 1],
    ['hands out none below 5 minutes when the mint fails', 4, undefined, undefined, 1],
  ])('%s', async (_, left, minted, token, mints) => {
    const fresh = mint(minted);
    const store = held({ token: 'old', expires: left * minute });
    expect(await tokenFor(store, fresh.run, 0)).toBe(token);
    expect(fresh.calls.n).toBe(mints);
  });

  it('mints again 5 minutes after a failed mint at the earliest', async () => {
    const failing = mint(undefined);
    const store = held({});
    for (const at of [0, 5 * minute - 1]) await tokenFor(store, failing.run, at);
    expect(failing.calls.n).toBe(1);
    await tokenFor(store, failing.run, 5 * minute);
    expect(failing.calls.n).toBe(2);
  });

  it('writes a file only the owner can read, and reads a broken one as empty', () => {
    const store = fileStore(path.join(root, 'cache', 'o', 'r.json'));
    store.write({ token: 't', expires: 1 });
    expect(statSync(path.join(root, 'cache', 'o', 'r.json')).mode & 0o777).toBe(0o600);
    expect(store.read()).toEqual({ token: 't', expires: 1 });
    writeFileSync(path.join(root, 'cache', 'o', 'r.json'), 'no json');
    expect(store.read()).toEqual({});
  });
});

it('finds the next gh after its own directory, never itself', () => {
  const dirs = ['before', 'own', 'again', 'real'].map((name) => path.join(root, 'path', name));
  for (const dir of dirs) mkdirSync(dir, { recursive: true });
  const [before, own, again, real] = dirs as [string, string, string, string];
  for (const dir of [before, real]) writeFileSync(path.join(dir, 'gh'), '', { mode: 0o755 });
  for (const dir of [own, again]) symlinkSync(SHIM, path.join(dir, 'gh'));
  expect(realGh(dirs.join(path.delimiter), SHIM)).toBe(path.join(real, 'gh'));
  expect(realGh([own, again].join(path.delimiter), SHIM)).toBeUndefined();
});

describe('bin/gh in front of a fake gh', () => {
  const TOKEN = 'ghs_wrapperToken0123456789';
  let server: Server;
  let mints = 0;
  let env: NodeJS.ProcessEnv;
  let fake: ReturnType<typeof createFakeGh>;
  let checkout: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const installation = String(request.url).endsWith('/installation');
      if (!installation) mints++;
      response.statusCode = installation ? 200 : 201;
      response.end(JSON.stringify(installation ? { id: 7, permissions: {} } : { token: TOKEN }));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    // answers with the identity it ran with; `issue view 9` fails with the token
    fake = createFakeGh(
      path.join(root, 'fake'),
      `({ args }) => {
        if (args[1] === 'set-default') return { rest: '' };
        const who = process.env.GH_TOKEN ? 'app' : 'login';
        if (args[2] === '9' && who === 'app') {
          process.stdout.write('partial');
          throw new Error('gh: Not Found (HTTP 404)');
        }
        if (args[1] === 'merge') { process.exitCode = 3; }
        return { rest: who + ' ' + args.join(' ') };
      }`,
    );
    const link = path.join(root, 'link');
    mkdirSync(link);
    symlinkSync(SHIM, path.join(link, 'gh'));
    checkout = path.join(root, 'checkout');
    mkdirSync(checkout);
    execFileSync('git', ['init', '-q'], { cwd: checkout });
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:o/r.git'], { cwd: checkout });
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const keyFile = path.join(root, 'app.pem');
    writeFileSync(keyFile, key.export({ type: 'pkcs1', format: 'pem' }));
    const base = fake.env();
    for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GH_HOST', 'GH_REPO'])
      delete base[name];
    env = {
      ...base,
      PATH: `${link}${path.delimiter}${base.PATH}`,
      DELIVER_GH_WRAPPER: '',
      DELIVER_APP_ID: '9',
      DELIVER_APP_KEY_FILE: keyFile,
      DELIVER_APP_KEY_COMMAND: '',
      DELIVER_APP_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      DELIVER_STATE_DIR: path.join(root, 'state'),
      XDG_CONFIG_HOME: path.join(root, 'config'),
    };
  });
  afterAll(() => void server.close());

  type Ran = { code: number; stdout: string; stderr: string };
  const gh = (args: string[], more: NodeJS.ProcessEnv = {}) =>
    new Promise<Ran>((done) => {
      const options = { cwd: checkout, env: { ...env, ...more }, encoding: 'utf8' } as const;
      execFile('gh', args, options, (error, stdout, stderr) =>
        done({ code: Number(error?.code ?? 0), stdout, stderr }),
      );
    });

  it('reads with one minted token, writes with the login, and repeats a failed read with it', async () => {
    expect((await gh(['pr', 'view', '12'])).stdout).toBe('app pr view 12\n');
    expect((await gh(['pr', 'checks', '12'])).stdout).toBe('app pr checks 12\n');
    expect(mints).toBe(1);
    expect(await gh(['pr', 'merge', '12'])).toEqual({
      code: 3,
      stdout: 'login pr merge 12\n',
      stderr: '',
    });
    expect(await gh(['issue', 'view', '9'])).toEqual({
      code: 0,
      stdout: 'login issue view 9\n',
      stderr: '',
    });
    expect((await gh(['pr', 'view', '12'], { DELIVER_GH_WRAPPER: 'off' })).stdout).toBe(
      'login pr view 12\n',
    );
    const cache = path.join(root, 'state', 'gh-tokens', 'o');
    expect(readdirSync(cache)).toEqual(['r.json']);
    expect(JSON.parse(readFileSync(path.join(cache, 'r.json'), 'utf8')).token).toBe(TOKEN);
    expect(JSON.stringify(fake.calls())).not.toContain(TOKEN);
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ['no app', { DELIVER_APP_ID: '' }],
    ['a mint that fails', { DELIVER_APP_KEY_FILE: '/none.pem' }],
  ])('reads with the login with %s', async (name, more) => {
    // a state directory of its own: no token cached by the case above
    const ran = await gh(['pr', 'view', '12'], {
      ...more,
      DELIVER_STATE_DIR: path.join(root, name),
    });
    expect(ran).toEqual({ code: 0, stdout: 'login pr view 12\n', stderr: '' });
  });
});
