import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFakeGh } from '../../helpers/fake-gh';

const SHIM = path.resolve(__dirname, '../../../skills/github/github-quota/bin/gh');

// End to end: the wrapper first on a temporary PATH, the fake gh behind it. Each case is its own process on purpose:
// the wrapper is a sh script that reads PATH, stdin and the environment of the call. POSIX only (the wrapper is sh).
describe.skipIf(process.platform === 'win32')('github-quota gh wrapper', () => {
  let tmp: string;
  let shimDir: string;
  let fake: ReturnType<typeof createFakeGh>;
  let state: string;
  const nodeDir = path.dirname(process.execPath);

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-quota-'));
    shimDir = path.join(tmp, 'shim');
    fs.mkdirSync(shimDir);
    fs.copyFileSync(SHIM, path.join(shimDir, 'gh'));
    fs.chmodSync(path.join(shimDir, 'gh'), 0o755);
    fake = createFakeGh(
      path.join(tmp, 'fake'),
      `(call) => {
        if (call.args[0] === 'fail') throw new Error('boom');
        if (call.args[1] === 'graphql') return { viewer: { login: 'octo' }, query: call.query };
        return { rest: { args: call.args } };
      }`,
    );
    state = path.join(tmp, 'state');
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const baseEnv = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, XDG_STATE_HOME: state, ...extra };
    for (const k of [
      'GH_TOKEN',
      'GITHUB_TOKEN',
      'CLAUDECODE',
      'OPENCODE',
      'DELIVER_RUN',
      'GH_QUOTA_PID',
      'GH_QUOTA_SKIP',
    ])
      if (!(k in extra)) delete env[k];
    return env;
  };
  const limit: { timeout?: number } = {};
  // timeout: a wrapper that ran itself again would never end; the limit turns such a loop into a failed case
  Object.assign(limit, { timeout: 10_000 });
  const run = (
    pathDirs: string[],
    args: string[],
    opts: { input?: string; env?: NodeJS.ProcessEnv } = {},
  ) =>
    spawnSync('gh', args, {
      cwd: tmp,
      encoding: 'utf8',
      input: opts.input ?? '',
      ...limit,
      env: {
        ...baseEnv(opts.env),
        PATH: [...pathDirs, fake.bin, nodeDir, '/usr/bin', '/bin'].join(':'),
      },
    });
  const direct = (args: string[], input = '') =>
    spawnSync(path.join(fake.bin, 'gh'), args, { encoding: 'utf8', input, env: baseEnv() });
  const logLines = () => {
    const dir = path.join(state, 'gh-calls');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
      .filter(Boolean)
      .map((l) => l.split('\t'));
  };
  const lastLog = () => logLines().at(-1) ?? [];

  it.each([
    ['gh api', ['api', 'repos/o/r/pulls', '--paginate'], '', 'GET', 'api repos/o/r/pulls'],
    ['gh pr list', ['pr', 'list', '--state', 'open'], '', '-', 'pr list'],
    [
      'a piped gh api graphql',
      ['api', 'graphql', '--input', '-'],
      '{"query":"{viewer{login}}"}',
      'POST',
      'api graphql',
    ],
  ])('passes %s through unchanged and logs one line', (_name, args, input, method, call) => {
    const before = logLines().length;
    const viaShim = run([shimDir], args, { input });
    const real = direct(args, input);
    expect(viaShim.status).toBe(0);
    expect({ out: viaShim.stdout, err: viaShim.stderr }).toEqual({
      out: real.stdout,
      err: real.stderr,
    });
    expect(logLines()).toHaveLength(before + 1);
    const [time, parent, grandparent, cwd, runId, agent, token, m, c, cache] = lastLog();
    expect(time).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(parent).toMatch(/^[^/\s]+$/);
    expect(grandparent).not.toBe('');
    expect(fs.realpathSync(cwd)).toBe(fs.realpathSync(tmp));
    expect([runId, agent, token, m, c, cache]).toEqual(['-', '-', 'login', method, call, 'pass']);
  });

  it('keeps the exit code and stderr of a failing call', () => {
    const viaShim = run([shimDir], ['fail']);
    expect(viaShim.status).toBe(1);
    expect(viaShim.stderr).toBe('boom\n');
  });

  it('does not recurse when its directory is on PATH twice or a second copy follows it', () => {
    const copyDir = path.join(tmp, 'copy');
    fs.mkdirSync(copyDir, { recursive: true });
    fs.copyFileSync(SHIM, path.join(copyDir, 'gh'));
    fs.chmodSync(path.join(copyDir, 'gh'), 0o755);
    const before = logLines().length;
    const r = run([shimDir, shimDir, copyDir], ['pr', 'view', '1']);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ args: ['pr', 'view', '1'] });
    expect(logLines()).toHaveLength(before + 1);
  });

  it('does not loop with another wrapper behind it that runs the first gh on PATH again', () => {
    const otherDir = path.join(tmp, 'other');
    fs.mkdirSync(otherDir, { recursive: true });
    fs.writeFileSync(
      path.join(otherDir, 'gh'),
      `#!/bin/sh\n# a foreign wrapper\nIFS=:\nfor d in $PATH; do [ "$d" = "${otherDir}" ] && continue; [ -x "$d/gh" ] && exec "$d/gh" "$@"; done\n`,
      { mode: 0o755 },
    );
    const r = run([shimDir, otherDir], ['repo', 'view']);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ args: ['repo', 'view'] });
  });

  it('runs and logs a gh that the real gh starts in a child shell (a gh shell alias)', () => {
    // The real gh is the last gh on PATH and runs `sh -c 'gh pr view 1'` as its child, like `gh alias set --shell`.
    const aliasDir = path.join(tmp, 'alias');
    fs.mkdirSync(aliasDir, { recursive: true });
    fs.writeFileSync(
      path.join(aliasDir, 'gh'),
      `#!/bin/sh\n# a real gh with a shell alias co\nif [ "$1" = co ]; then sh -c 'gh pr view 1'; exit $?; fi\nexec "${path.join(fake.bin, 'gh')}" "$@"\n`,
      { mode: 0o755 },
    );
    const before = logLines().length;
    const r = spawnSync('gh', ['co'], {
      cwd: tmp,
      encoding: 'utf8',
      ...limit,
      env: { ...baseEnv(), PATH: [shimDir, aliasDir, nodeDir, '/usr/bin', '/bin'].join(':') },
    });
    expect({ status: r.status, err: r.stderr }).toEqual({ status: 0, err: '' });
    expect(JSON.parse(r.stdout)).toEqual({ args: ['pr', 'view', '1'] });
    expect(
      logLines()
        .slice(before)
        .map((l) => l[8]),
    ).toEqual(['co', 'pr view']);
  });

  it.each([
    [
      'api fields, headers and the query string',
      [
        'api',
        'repos/o/r/issues?token=q1',
        '-f',
        'title=f1',
        '-F',
        'n=f2',
        '--raw-field=f3',
        '-H',
        'Authorization: token h1',
        '--method',
        'PATCH',
      ],
      'PATCH',
      'api repos/o/r/issues',
    ],
    [
      'api with fields and no method',
      ['api', '-H', 'X: h1', 'repos/o/r/labels', '--field', 'name=f1'],
      'POST',
      'api repos/o/r/labels',
    ],
    ['gh secret', ['secret', 'set', 'NAME', '--body', 'f1'], '-', 'secret set'],
    ['gh auth', ['auth', 'login', '--with-token'], '-', 'auth login'],
    ['a body', ['issue', 'comment', '12', '--body', 'f1'], '-', 'issue comment'],
  ])('logs only command words and route for %s', (_name, args, method, call) => {
    const r = run([shimDir], args, { input: 'stdin-secret', env: { GH_TOKEN: 'ghp_tok1' } });
    expect(r.status).toBe(0);
    const line = lastLog();
    expect(line.slice(5)).toEqual(['-', 'login-env', method, call, 'pass']);
    expect(line.join('\t')).not.toMatch(/ghp_tok1|stdin-secret|f1|f2|f3|h1|q1|Authorization/);
  });

  it.each([
    [{ GH_TOKEN: 'ghs_app1', CLAUDECODE: '1', DELIVER_RUN: 'run-7' }, ['run-7', 'claude', 'app']],
    [{ GITHUB_TOKEN: 'ghs_app2', OPENCODE: '1' }, ['-', 'opencode', 'app']],
  ])('logs run, agent and kind of token of %o, never the token', (env, expected) => {
    run([shimDir], ['run', 'list'], { env });
    const line = lastLog();
    expect(line.slice(4, 7)).toEqual(expected);
    expect(line.join('\t')).not.toMatch(/ghs_app/);
  });

  it('runs the call unchanged and silently when the log directory cannot be written', () => {
    const blocked = path.join(tmp, 'blocked');
    fs.writeFileSync(blocked, 'a file, not a directory');
    const args = ['api', 'graphql', '--input', '-'];
    const input = '{"query":"{a}"}';
    const r = run([shimDir], args, { input, env: { XDG_STATE_HOME: blocked } });
    expect({ status: r.status, out: r.stdout, err: r.stderr }).toEqual({
      status: 0,
      out: direct(args, input).stdout,
      err: '',
    });
  });

  it('fails with 127 when no gh follows it on PATH', () => {
    const r = spawnSync(path.join(shimDir, 'gh'), ['--version'], {
      encoding: 'utf8',
      env: { ...baseEnv(), PATH: shimDir },
    });
    expect(r.status).toBe(127);
    expect(r.stderr).toMatch(/no gh on PATH/);
  });
});
