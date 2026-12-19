import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pruneCache } from '../../../skills/github/github-quota/scripts/etag-cache.mts';
import { createFakeGh } from '../../helpers/fake-gh';

const skill = path.resolve(__dirname, '../../../skills/github/github-quota');

const which = (cmd: string) => {
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : undefined;
};
const JQ = which('jq');

// Output of the real gh 2.108.0 for `gh api <route> --jq <filter>` on the body MILESTONES (recorded once by hand).
const MILESTONES =
  '[{"name":"M1 <a&b>","number":1,"open":true,"due":null,"labels":{"z":1,"a":[2,3],"10":0,"9":0}},' +
  '{"name":"M2","number":2,"open":false,"due":"2026-12-31","labels":{}}]';
const JQ_CASES: [string, string, string][] = [
  ['a string', '.[0].name', 'M1 <a&b>\n'],
  ['a number', '.[0].number', '1\n'],
  ['an array', '[.[].number]', '[1,2]\n'],
  [
    'an object',
    '.[0]',
    '{"due":null,"labels":{"10":0,"9":0,"a":[2,3],"z":1},"name":"M1 \\u003ca\\u0026b\\u003e","number":1,"open":true}\n',
  ],
  ['.[] | .name', '.[] | .name', 'M1 <a&b>\nM2\n'],
  ['length', 'length', '2\n'],
  // gh (gojq) walks an object's keys sorted, not in the order of the body
  ['to_entries on an object', '.[0].labels | to_entries[0].key', '10\n'],
  ['.[] on an object', '[.[0].labels[]]', '[0,0,[2,3],1]\n'],
  ['null', '.[0].due', '\n'],
];

// End to end: bin/gh of the skill first on PATH (it finds scripts/etag-cache.mts next to it), a fake gh behind it
// that plays GitHub: `-i` gives status, headers and body, a matching If-None-Match gives 304 and exit 1 like gh.
// Each call is its own process on purpose: the wrapper is sh and reads PATH, stdout and the environment.
describe.skipIf(process.platform === 'win32')('github-quota ETag cache', () => {
  let tmp: string;
  let state: string;
  let upstream: string;
  let fake: ReturnType<typeof createFakeGh>;
  let tools: string;
  let jqDir: string;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-etag-'));
    state = path.join(tmp, 'state');
    upstream = path.join(tmp, 'upstream.json');
    // PATH without /usr/bin (which may hold a jq): the commands the wrapper needs, jq only where a case wants it.
    tools = path.join(tmp, 'tools');
    jqDir = path.join(tmp, 'jq');
    fs.mkdirSync(tools);
    fs.mkdirSync(jqDir);
    for (const cmd of ['ps', 'date', 'mkdir', 'tr', 'node'])
      fs.symlinkSync(which(cmd) ?? process.execPath, path.join(tools, cmd));
    if (JQ) fs.symlinkSync(JQ, path.join(jqDir, 'jq'));
    fake = createFakeGh(
      path.join(tmp, 'fake'),
      `(call) => {
        const a = call.args;
        if (a[0] === 'auth') return { raw: 'gho_login1\\n' };
        if (a[0] !== 'api' || a[1] === 'graphql' || a.some((x) => /^-(X|-method)/.test(x) && !/GET/.test(x)))
          return { raw: 'write ok\\n' };
        const res = JSON.parse(fs.readFileSync(${JSON.stringify(upstream)}, 'utf8'))[a[1]];
        const inm = a.find((x, i) => a[i - 1] === '-H' && /^If-None-Match: /.test(x))?.slice(15);
        const include = a.includes('-i');
        if (!res) {
          const body = '{"message":"Not Found"}';
          const head = 'HTTP/2.0 404 Not Found\\nContent-Type: application/json\\r\\n\\r\\n';
          return { raw: (include ? head : '') + body, stderr: 'gh: Not Found (HTTP 404)\\n', exit: 1 };
        }
        if (include && inm === res.etag)
          return { raw: 'HTTP/2.0 304 Not Modified\\nEtag: ' + res.etag + '\\r\\n\\r\\n', stderr: 'gh: HTTP 304\\n', exit: 1 };
        if (include)
          return { raw: 'HTTP/2.0 200 OK\\nContent-Type: application/json\\r\\nEtag: ' + res.etag + '\\r\\n\\r\\n' + res.body };
        return { raw: res.body };
      }`,
    );
    setUpstream({
      'repos/o/r/milestones': { etag: 'W/"e1"', body: '[{"title":"M1"}]' },
      'repos/o/r/jq': { etag: '"j1"', body: MILESTONES },
      'repos/o/r/tokens': { etag: '"t1"', body: '{"t":1}' },
      'repos/o/r/broken': { etag: '"b1"', body: '{"b":1}' },
      'repos/o/r/labels': { etag: '"l1"', body: '[]' },
      'repos/{owner}/{repo}/milestones': { etag: '"p1"', body: '[]' },
    });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  function setUpstream(routes: Record<string, { etag: string; body: string }>) {
    const old = fs.existsSync(upstream) ? JSON.parse(fs.readFileSync(upstream, 'utf8')) : {};
    fs.writeFileSync(upstream, JSON.stringify({ ...old, ...routes }));
  }

  const limit: { timeout?: number } = {};
  // timeout: a wrapper that ran itself again would never end; the limit turns such a loop into a failed case
  Object.assign(limit, { timeout: 10_000 });
  const gh = (
    args: string[],
    opts: { env?: NodeJS.ProcessEnv; jq?: boolean; stateDir?: string } = {},
  ) => {
    const env: NodeJS.ProcessEnv = { HOME: tmp, XDG_STATE_HOME: opts.stateDir ?? state };
    if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR;
    const dirs = [path.join(skill, 'bin'), fake.bin, tools, ...(opts.jq === false ? [] : [jqDir])];
    return spawnSync('gh', args, {
      cwd: tmp,
      encoding: 'utf8',
      ...limit,
      env: { ...env, ...opts.env, PATH: dirs.join(':') },
    });
  };
  const lastCalls = (n: number) => fake.calls().slice(-n);
  const apiCalls = (since: number) =>
    fake
      .calls()
      .slice(since)
      .filter((c) => c.args[0] === 'api');
  const lastOutcome = () => {
    const dir = path.join(state, 'gh-calls');
    const lines = fs
      .readdirSync(dir)
      .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
      .filter(Boolean);
    return lines.at(-1)?.split('\t').at(-1);
  };
  const cacheFiles = (dir = state) => {
    const d = path.join(dir, 'gh-cache');
    return fs.existsSync(d) ? fs.readdirSync(d).map((f) => path.join(d, f)) : [];
  };

  it('revalidates a second identical read with If-None-Match and prints the stored bytes on 304', () => {
    const args = ['api', 'repos/o/r/milestones'];
    const before = fake.calls().length;
    const first = gh(args, { env: { GH_TOKEN: 'ghp_one' } });
    expect({ out: first.stdout, err: first.stderr, status: first.status }).toEqual({
      out: '[{"title":"M1"}]',
      err: '',
      status: 0,
    });
    expect(lastOutcome()).toBe('miss');
    const second = gh(args, { env: { GH_TOKEN: 'ghp_one' } });
    expect({ out: second.stdout, err: second.stderr, status: second.status }).toEqual({
      out: '[{"title":"M1"}]',
      err: '',
      status: 0,
    });
    expect(lastOutcome()).toBe('hit');
    expect(apiCalls(before).map((c) => c.args)).toEqual([
      ['api', 'repos/o/r/milestones', '-i'],
      ['api', 'repos/o/r/milestones', '-i', '-H', 'If-None-Match: W/"e1"'],
    ]);
  });

  it('replaces the stored answer when a 200 brings a new ETag', () => {
    const env = { GH_TOKEN: 'ghp_change' };
    setUpstream({ 'repos/o/r/change': { etag: '"c1"', body: '{"v":1}' } });
    expect(gh(['api', 'repos/o/r/change'], { env }).stdout).toBe('{"v":1}');
    setUpstream({ 'repos/o/r/change': { etag: '"c2"', body: '{"v":2}' } });
    const changed = gh(['api', 'repos/o/r/change'], { env });
    expect([changed.stdout, changed.status, lastOutcome()]).toEqual(['{"v":2}', 0, 'miss']);
    const before = fake.calls().length;
    const again = gh(['api', 'repos/o/r/change'], { env });
    expect([again.stdout, lastOutcome()]).toEqual(['{"v":2}', 'hit']);
    expect(apiCalls(before)[0].args).toContain('If-None-Match: "c2"');
  });

  it('keeps one entry per token, named by a hash, never holding the token', () => {
    const route = ['api', 'repos/o/r/tokens'];
    const before = fake.calls().length;
    gh(route, { env: { GH_TOKEN: 'ghp_tokenA' } });
    gh(route, { env: { GH_TOKEN: 'ghp_tokenB' } });
    gh(route); // the stored login: gh auth token
    gh(route, { env: { GITHUB_TOKEN: 'ghp_tokenA' } });
    const inm = apiCalls(before).map((c) => c.args.includes('-H'));
    expect(inm).toEqual([false, false, false, true]);
    for (const file of cacheFiles()) {
      const text = fs.readFileSync(file, 'utf8');
      expect(path.basename(file)).toMatch(/^[0-9a-f]{64}\.json$/);
      expect(text).not.toMatch(/ghp_token|gho_login1/);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(fs.statSync(path.join(state, 'gh-cache')).mode & 0o777).toBe(0o700);
  });

  it.skipIf(!JQ).each(JQ_CASES)(
    '--jq with %s gives the output of the real gh on a miss and on a hit',
    (_name, filter, expected) => {
      const env = { GH_TOKEN: `ghp_jq_${filter}` };
      const miss = gh(['api', 'repos/o/r/jq', '--jq', filter], { env });
      expect([miss.stdout, miss.stderr, miss.status, lastOutcome()]).toEqual([
        expected,
        '',
        0,
        'miss',
      ]);
      const hit = gh(['api', 'repos/o/r/jq', '-q', filter], { env });
      expect([hit.stdout, hit.stderr, hit.status, lastOutcome()]).toEqual([expected, '', 0, 'hit']);
    },
  );

  it.skipIf(!JQ)('prints nothing with --silent, on a miss and on a hit', () => {
    const env = { GH_TOKEN: 'ghp_silent' };
    for (const outcome of ['miss', 'hit']) {
      const r = gh(['api', 'repos/o/r/jq', '--silent', '--jq', '.[0]'], { env });
      expect([r.stdout, r.status, lastOutcome()]).toEqual(['', 0, outcome]);
    }
  });

  it.each([
    ['--jq without jq on PATH', ['api', 'repos/o/r/jq', '--jq', '.[0].name'], false],
    ['--paginate', ['api', 'repos/o/r/jq', '--paginate'], true],
    ['--template', ['api', 'repos/o/r/jq', '--template', '{{.}}'], true],
    ['-t', ['api', 'repos/o/r/jq', '-t', '{{.}}'], true],
    ['-i', ['api', 'repos/o/r/jq', '-i'], true],
    ['--include', ['api', 'repos/o/r/jq', '--include'], true],
    ['a field', ['api', 'repos/o/r/labels', '-f', 'name=x'], true],
    ['--raw-field', ['api', 'repos/o/r/labels', '--raw-field=name=x'], true],
    ['-F', ['api', 'repos/o/r/labels', '-F', 'n=1', '-X', 'GET'], true],
    ['--input', ['api', 'repos/o/r/labels', '--input', '-'], true],
    ['-X POST', ['api', '-X', 'POST', 'repos/o/r/labels'], true],
    ['-XPOST', ['api', '-XPOST', 'repos/o/r/labels'], true],
    ['--method=PATCH', ['api', '--method=PATCH', 'repos/o/r/labels'], true],
    ['GraphQL', ['api', 'graphql', '-f', 'query={viewer{login}}'], true],
    ['a placeholder', ['api', 'repos/{owner}/{repo}/milestones'], true],
    ['a command', ['pr', 'list'], true],
    ['its own If-None-Match', ['api', 'repos/o/r/jq', '-H', 'If-None-Match: "x"'], true],
    ['its own if-none-match', ['api', 'repos/o/r/jq', '--header=if-none-match: "x"'], true],
  ])('passes %s through unchanged', (_name, args, jq) => {
    const before = fake.calls().length;
    const r = gh(args as string[], { jq: jq as boolean, env: { GH_TOKEN: 'ghp_pass' } });
    expect(r.status).toBe(0);
    expect(
      fake
        .calls()
        .slice(before)
        .map((c) => c.args),
    ).toEqual([args]);
    expect(lastOutcome()).toBe('pass');
  });

  it('passes every call through with GITHUB_QUOTA_CACHE=off', () => {
    const args = ['api', 'repos/o/r/milestones'];
    const r = gh(args, { env: { GH_TOKEN: 'ghp_one', GITHUB_QUOTA_CACHE: 'off' } });
    expect([r.stdout, r.status]).toEqual(['[{"title":"M1"}]', 0]);
    expect(lastCalls(1)[0].args).toEqual(args);
    expect(lastOutcome()).toBe('pass');
  });

  it('passes an HTTP error of the real gh through unchanged', () => {
    const r = gh(['api', 'repos/o/r/missing'], { env: { GH_TOKEN: 'ghp_err' } });
    expect({ out: r.stdout, err: r.stderr, status: r.status }).toEqual({
      out: '{"message":"Not Found"}',
      err: 'gh: Not Found (HTTP 404)\n',
      status: 1,
    });
    expect(lastCalls(1)[0].args).toEqual(['api', 'repos/o/r/missing']);
    expect(lastOutcome()).toBe('pass');
  });

  it.each([
    ['broken', (f: string) => fs.writeFileSync(f, '{not json')],
    ['unreadable', (f: string) => fs.chmodSync(f, 0)],
  ])('treats a %s entry as a miss', (_name, spoil) => {
    const env = { GH_TOKEN: `ghp_${_name}` };
    const known = new Set(cacheFiles());
    gh(['api', 'repos/o/r/broken'], { env });
    for (const f of cacheFiles().filter((f) => !known.has(f))) spoil(f);
    const before = fake.calls().length;
    const r = gh(['api', 'repos/o/r/broken'], { env });
    expect([r.stdout, r.stderr, r.status, lastOutcome()]).toEqual(['{"b":1}', '', 0, 'miss']);
    expect(apiCalls(before)[0].args).toEqual(['api', 'repos/o/r/broken', '-i']);
  });

  it('answers when the cache directory cannot be written', () => {
    const blocked = path.join(tmp, 'blocked');
    fs.writeFileSync(blocked, 'a file, not a directory');
    const r = gh(['api', 'repos/o/r/milestones'], {
      stateDir: blocked,
      env: { GH_TOKEN: 'ghp_blocked' },
    });
    expect([r.stdout, r.stderr, r.status]).toEqual(['[{"title":"M1"}]', '', 0]);
  });

  it('prunes entries unused for 7 days, then the least recently used above the size limit', () => {
    const dir = path.join(tmp, 'prune');
    fs.mkdirSync(dir);
    const now = Date.now();
    const put = (name: string, size: number, daysAgo: number) => {
      fs.writeFileSync(path.join(dir, name), 'x'.repeat(size));
      const t = new Date(now - daysAgo * 86_400_000);
      fs.utimesSync(path.join(dir, name), t, t);
    };
    put('old.json', 10, 8);
    put('lru.json', 60, 3);
    put('mid.json', 30, 2);
    put('new.json', 30, 1);
    expect(pruneCache(dir, now, 70).sort()).toEqual(['lru.json', 'old.json']);
    expect(fs.readdirSync(dir).sort()).toEqual(['mid.json', 'new.json']);
  });
});
