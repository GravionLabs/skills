import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { PwshWorker } from '../../helpers/pwsh-worker';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/rs/rs-build-cache/scripts/Test-BuildCache.ps1',
);
const SHIM = '/home/me/.local/lib/kache/shims/cargo';
const PLAIN = '/home/me/.cargo/bin/cargo';

type Check = { name: string; status: string; detail: string; fix: string };
type Setup = {
  kache?: boolean;
  daemon?: boolean;
  reflinks?: string;
  failing?: { label: string; optional: boolean };
  zsh?: string;
  bash?: string;
  cleanup?: number | null;
  target?: string;
  linked?: boolean;
  /** both shells find the shim of cargo-slots first; true: kache's shim comes next on their PATH */
  slots?: boolean;
};

describe('Test-BuildCache.ps1', () => {
  let worker: PwshWorker;
  let tmp: string;
  let repo: string;
  let n = 0;

  beforeAll(() => {
    worker = new PwshWorker(SCRIPT);
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'build-cache-')));
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  /** A repository and stubs of kache, cargo and the shells that answer as `setup` says. */
  const run = async (setup: Setup, ...args: string[]) => {
    const dir = path.join(tmp, `case-${++n}`);
    const bin = path.join(dir, 'bin');
    repo = path.join(dir, 'repo');
    fs.mkdirSync(bin, { recursive: true });
    fs.mkdirSync(repo);
    fs.writeFileSync(path.join(repo, 'Cargo.toml'), '[package]\nname = "x"\n');
    if (setup.linked) fs.symlinkSync(bin, path.join(repo, 'target'));
    const stub = (name: string, body: string) =>
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    const json = (name: string, value: unknown) => {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
      return `cat '${path.join(dir, name)}'`;
    };
    const check = (label: string, pass: boolean, optional: boolean, detail: string) => ({
      label,
      pass,
      optional,
      detail,
      fix: pass ? null : `fix ${label}`,
    });
    const doctor = json('doctor.json', {
      version: '2.6.0',
      checks: [
        check('Link layout', true, false, `works (reflinks ${setup.reflinks ?? 'supported'})`),
        check('Daemon version', setup.daemon ?? true, true, 'v2.6.0'),
        ...(setup.failing ? [check(setup.failing.label, false, setup.failing.optional, 'x')] : []),
      ],
    });
    const config = json('config.json', { value: setup.cleanup === undefined ? 2 : setup.cleanup });
    if (setup.kache ?? true)
      stub('kache', `case "$1" in doctor) ${doctor};; config) ${config};; esac`);
    const metadata = json('metadata.json', {
      workspace_root: repo,
      target_directory: setup.target ?? path.join(repo, 'target'),
    });
    stub('cargo', metadata);
    let shell = (found: string) => `echo ${found}`;
    if (setup.slots !== undefined) {
      const at = (...parts: string[]) => path.join(dir, ...parts);
      for (const sub of ['slots', 'kache/shims', 'rustup'])
        fs.mkdirSync(at(sub), { recursive: true });
      fs.writeFileSync(at('cargo-slots.mts'), '', { mode: 0o755 });
      fs.symlinkSync(at('cargo-slots.mts'), at('slots', 'cargo'));
      fs.writeFileSync(at('kache/shims', 'cargo'), '', { mode: 0o755 });
      fs.writeFileSync(at('rustup', 'cargo'), '', { mode: 0o755 });
      const dirs = [at('slots'), ...(setup.slots ? [at('kache/shims')] : []), at('rustup')];
      shell = () => `echo ${at('slots', 'cargo')}; echo 'PATH=${dirs.join(':')}'`;
    }
    stub('zsh', `echo greeting; ${shell(setup.zsh ?? SHIM)}`);
    stub('bash', shell(setup.bash ?? SHIM));
    return worker.run(['-Path', repo, ...args], {
      cwd: repo,
      // no other PATH entry: a kache of the machine must not answer
      env: { ...process.env, SHELL: '/bin/zsh', PATH: `${bin}${path.delimiter}/usr/bin:/bin` },
    });
  };
  const checks = async (setup: Setup) => {
    const r = await run(setup, '-Json');
    const list = JSON.parse(r.stdout) as Check[];
    return { status: r.status, of: (name: string) => list.find((c) => c.name === name), list };
  };

  it('a complete setup passes every check', async () => {
    const r = await checks({});
    expect(r.list.filter((c) => c.status !== 'ok')).toEqual([]);
    expect(r.list.length).toBe(8);
    expect(r.status).toBe(0);
  });

  it('prints a line per check and the fix of a problem', async () => {
    const r = await run({ daemon: false });
    expect(r.stdout).toMatch(/^✓ copy-on-write: /m);
    expect(r.stdout).toMatch(/^✗ daemon: .*\n {4}fix: kache daemon start$/m);
    expect(r.status).toBe(1);
  });

  it('a missing kache is a problem and the target is still checked', async () => {
    const r = await checks({ kache: false });
    expect(r.list.map((c) => [c.name, c.status])).toEqual([
      ['kache', 'fail'],
      ['target', 'ok'],
    ]);
    expect(r.status).toBe(1);
  });

  it('warnings carry a fix and do not fail the check', async () => {
    const r = await checks({
      bash: PLAIN,
      reflinks: 'unsupported on this filesystem',
      cleanup: null,
      failing: { label: 'C/C++ shims', optional: true },
    });
    const warnings = r.list.filter((c) => c.status === 'warn');
    expect(warnings.map((c) => c.name).sort()).toEqual([
      'cache.auto_clean_idle_targets_days',
      'cache.auto_clean_superseded_executables',
      'copy-on-write',
      'doctor: C/C++ shims',
      'shim: bash',
    ]);
    expect(warnings.every((c) => c.fix)).toBe(true);
    expect(r.of('shim: zsh')?.status).toBe('ok');
    expect(r.status).toBe(0);
  });

  it('problems carry a fix and fail the check', async () => {
    const r = await checks({
      zsh: PLAIN,
      target: '/shared/target',
      failing: { label: 'Cache probe', optional: false },
    });
    const problems = r.list.filter((c) => c.status === 'fail');
    expect(problems.map((c) => c.name).sort()).toEqual([
      'doctor: Cache probe',
      'shim: zsh',
      'target',
    ]);
    expect(problems.every((c) => c.fix)).toBe(true);
    expect(r.of('target')?.detail).toContain('/shared/target');
    expect(r.status).toBe(1);
  });

  it('accepts the cargo-slots shim when that of kache comes next', async () => {
    const r = await checks({ slots: true });
    expect(r.of('shim: zsh')?.status).toBe('ok');
    expect(r.of('shim: zsh')?.detail).toContain('/kache/shims/cargo');
    expect(r.status).toBe(0);
  });

  it('fails when the cargo-slots shim is not followed by that of kache', async () => {
    const r = await checks({ slots: false });
    expect(r.of('shim: zsh')?.status).toBe('fail');
    expect(r.of('shim: zsh')?.detail).toContain('/rustup/cargo');
    expect(r.status).toBe(1);
  });

  it('a symlinked target is a problem', async () => {
    const r = await checks({ linked: true });
    expect(r.of('target')?.status).toBe('fail');
    expect(r.of('target')?.detail).toContain('is a link to');
  });

  it('a missing directory ends with exit 2', async () => {
    const r = await worker.run(['-Path', path.join(tmp, 'none')], { cwd: tmp });
    expect(r.status).toBe(2);
  });
});
