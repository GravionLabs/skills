import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const SHIM = path.resolve(__dirname, '../../../skills/rs/rs-build-cache/scripts/cargo-slots.mts');

// A cargo that records its start and does what FAKE says.
const FAKE_CARGO = `#!/bin/sh
echo "$PWD $*" >> "$LOG"
case "$FAKE" in
  hold) exec "$BIN/hold" ;;
  fail) echo out; echo err >&2; exit 7 ;;
  nested) unset FAKE; cargo check && "$BIN/../shim/cargo" test ;;
  leave) sleep 120 >/dev/null 2>&1 & echo $! > "$BIN/../left" ;;
  *) echo out ;;
esac
`;
// runs until the test ends it or creates the file `release`
const HOLD = `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(process.env.BIN + '/../held', process.pid + '\\n');
const end = () => fs.existsSync(process.env.BIN + '/../release') && process.exit(0);
fs.watch(process.env.BIN + '/..', end);
end();
`;
const FAKE_SYSTEMD_RUN = `#!/bin/sh
echo "$*" >> "$BIN/../systemd.log"
[ -n "$NO_SCOPE" ] && { echo "Failed to connect to bus" >&2; exit 1; }
while [ "$1" != -- ]; do shift; done
shift
exec "$@"
`;

type Result = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};
type Run = { child: ChildProcess; done: Promise<Result>; stderr: () => string };

describe.skipIf(process.platform === 'win32')('cargo-slots', () => {
  let tmp: string;
  let dir: string;
  let running: ChildProcess[];
  let n = 0;

  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-slots-')));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const at = (...parts: string[]) => path.join(dir, ...parts);
  const write = (file: string, body: string) => fs.writeFileSync(at(file), body, { mode: 0o755 });
  const read = (file: string) =>
    fs.existsSync(at(file)) ? fs.readFileSync(at(file), 'utf8').trim().split('\n') : [];
  const config = (value: unknown) =>
    write('home/.config/gravionlabs/cargo-slots.json', JSON.stringify(value));

  beforeEach(() => {
    dir = path.join(tmp, `case-${++n}`);
    running = [];
    for (const sub of ['shim', 'bin', 'home/.config/gravionlabs', 'a', 'b', 'c'])
      fs.mkdirSync(at(sub), { recursive: true });
    fs.symlinkSync(SHIM, at('shim', 'cargo'));
    fs.symlinkSync(process.execPath, at('bin', 'node'));
    write('bin/cargo', FAKE_CARGO);
    write('bin/hold', HOLD);
    write('bin/systemd-run', FAKE_SYSTEMD_RUN);
  });
  afterEach(() => {
    // lets every held cargo end, also one whose shim a case killed
    write('release', '');
    for (const child of running) child.kill('SIGKILL');
  });

  const PATH = (...dirs: string[]) => dirs.join(path.delimiter);

  /** Starts the shim as `cargo <args>`; `detached` gives it a process group of its own. */
  const start = (
    args: string[],
    env: Record<string, string> = {},
    options: { cwd?: string; detached?: boolean } = {},
  ): Run => {
    const child = spawn(at('shim', 'cargo'), args, {
      cwd: at(options.cwd ?? 'a'),
      detached: options.detached,
      env: {
        HOME: at('home'),
        TMPDIR: os.tmpdir(),
        PATH: PATH(at('shim'), at('bin'), '/usr/bin', '/bin'),
        BIN: at('bin'),
        LOG: at('cargo.log'),
        ...env,
      },
    });
    running.push(child);
    let stdout = '';
    let stderr = '';
    child.stdout!.on('data', (data) => (stdout += data));
    child.stderr!.on('data', (data) => (stderr += data));
    const done = new Promise<Result>((resolve) =>
      child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr })),
    );
    return { child, done, stderr: () => stderr };
  };
  const cargo = (args: string[], env?: Record<string, string>) => start(args, env).done;
  const until = async (condition: () => boolean) => {
    // timeout: several node processes start before the condition holds, on a loaded runner too
    await expect.poll(condition, { timeout: 10000, interval: 20 }).toBe(true);
  };
  const held = (count: number) => until(() => read('held').length === count);
  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };

  it('a third build waits for one of two slots, whatever the directory', async () => {
    const first = start(['build'], { FAKE: 'hold' }, { cwd: 'a' });
    const second = start(['test'], { FAKE: 'hold' }, { cwd: 'b' });
    await held(2);
    const third = start(['check'], {}, { cwd: 'c' });
    await until(() => third.stderr().includes('waiting'));
    expect(read('cargo.log')).toHaveLength(2);

    first.child.kill('SIGTERM');
    const result = await third.done;
    expect(result.stderr).toBe('cargo-slots: waiting for a free build slot (2 in use)\n');
    expect(result.stdout).toBe('out\n');
    expect(read('cargo.log').at(-1)).toBe(`${at('c')} check`);
    expect(second.child.exitCode).toBeNull();
  });

  it('the number of slots is a setting of the machine', async () => {
    config({ slots: 1 });
    start(['build'], { FAKE: 'hold' });
    await held(1);
    const next = start(['build']);
    await until(() => next.stderr().includes('(1 in use)'));
    expect(read('cargo.log')).toHaveLength(1);
  });

  it.each([0, -1, 1.5, '2', null])('refuses %j slots and names the setting', async (slots) => {
    config({ slots });
    const result = await cargo(['build']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/"slots" in .*cargo-slots\.json must be a whole number/);
    expect(read('cargo.log')).toEqual([]);
  });

  it('only the building subcommands take a slot', async () => {
    config({ slots: 1 });
    start(['build'], { FAKE: 'hold' });
    await held(1);

    for (const args of [
      ['run'],
      ['metadata'],
      ['fmt'],
      ['--version'],
      ['--color', 'test', 'fmt'],
    ]) {
      const result = await cargo(args);
      expect([args, result.status, result.stderr]).toEqual([args, 0, '']);
    }

    const builds = 'build check clippy test bench doc rustc install nextest b c t d'.split(' ');
    const waiting = [
      ...builds.map((name) => [name]),
      ['+nightly', '-v', '--config', 'x', 'test'],
    ].map((args) => start(args));
    await until(() => waiting.every((run) => run.stderr().includes('waiting')));
    expect(read('cargo.log')).toHaveLength(6);
  });

  it('a cargo started by a build takes no second slot, by PATH or by the path of the shim', async () => {
    config({ slots: 1 });
    expect(await cargo(['build'], { FAKE: 'nested' })).toMatchObject({ status: 0, stderr: '' });
    expect(read('cargo.log').map((line) => line.split(' ')[1])).toEqual(['build', 'check', 'test']);
  });

  it('the slot is free after a failed build, and output and exit code are passed on', async () => {
    config({ slots: 1 });
    const failed = await cargo(['build'], { FAKE: 'fail' });
    expect(failed).toMatchObject({ status: 7, stdout: 'out\n', stderr: 'err\n' });
    expect((await cargo(['build'])).stderr).toBe('');
  });

  it('the slot is free after shim and cargo were ended with SIGKILL', async () => {
    config({ slots: 1 });
    const first = start(['build'], { FAKE: 'hold' }, { detached: true });
    await held(1);
    process.kill(-first.child.pid!, 'SIGKILL');
    await first.done;
    expect(await cargo(['build'])).toMatchObject({ status: 0, stderr: '' });
  });

  it('a process that the build left running does not hold the slot', async () => {
    config({ slots: 1 });
    await cargo(['build'], { FAKE: 'leave' });
    const left = Number(read('left')[0]);
    try {
      expect(alive(left)).toBe(true);
      expect(await cargo(['build'])).toMatchObject({ status: 0, stderr: '' });
    } finally {
      process.kill(left, 'SIGKILL');
    }
  });

  it.each(['SIGINT', 'SIGTERM'] as const)('%s to the shim ends cargo', async (signal) => {
    const run = start(['build'], { FAKE: 'hold' });
    await held(1);
    const pid = Number(read('held')[0]);
    run.child.kill(signal);
    expect((await run.done).signal).toBe(signal);
    await until(() => !alive(pid));
  });

  /** A `cargo` in `wrapper/` that does as kache: it runs the first cargo of the PATH that is not itself. */
  const wrapper = () => {
    fs.mkdirSync(at('wrapper'));
    write(
      'wrapper/cargo',
      `#!/bin/sh\necho wrapper >> "$LOG"\nPATH=$(echo "$PATH" | sed "s|\${0%/cargo}:||")\ncargo "$@"\n`,
    );
    return { PATH: PATH(at('shim'), at('wrapper'), at('bin'), '/usr/bin', '/bin') };
  };

  it('runs a wrapper that calls the first other cargo of the PATH, without looping', async () => {
    const env = wrapper();
    for (const command of ['build', 'metadata']) {
      expect(await cargo([command], env)).toMatchObject({ status: 0, stdout: 'out\n' });
    }
    expect(read('cargo.log')).toEqual([
      'wrapper',
      `${at('a')} build`,
      'wrapper',
      `${at('a')} metadata`,
    ]);
  });

  it.each([false, true])(
    'a build below `run` uses the same cargo as `run` (wrapper: %s)',
    async (wrapped) => {
      // `run` starts a program that builds; a second cargo stands behind the first, as the one of a distribution
      fs.mkdirSync(at('distro'));
      write('distro/cargo', '#!/bin/sh\necho "distro $*" >> "$LOG"\n');
      write('bin/cargo', '#!/bin/sh\necho "first $*" >> "$LOG"\n[ "$1" != run ] || cargo build\n');
      const dirs = [at('shim'), at('bin'), at('distro'), '/usr/bin', '/bin'];
      if (wrapped) dirs.splice(1, 0, wrapper().PATH.split(path.delimiter)[1]);
      expect(await cargo(['run'], { PATH: PATH(...dirs) })).toMatchObject({
        status: 0,
        stderr: '',
      });
      expect(read('cargo.log').filter((line) => line !== 'wrapper')).toEqual([
        'first run',
        'first build',
      ]);
    },
  );

  it('ends a loop of a wrapper that changes the arguments every time', async () => {
    const env = wrapper();
    // keeps the PATH, so every round finds it again
    write('wrapper/cargo', '#!/bin/sh\n"$BIN/../shim/cargo" -v "$@"\n');
    const result = await cargo(['metadata'], env);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/cargo-slots: 32 cargo calls below each other/);
  });

  // systemd is Linux only
  describe.runIf(process.platform === 'linux')('memory limit', () => {
    const SCOPE =
      '--user --scope --quiet --collect -p MemoryMax=8G -p MemorySwapMax=0 --expand-environment=no --';

    it('is not set by default', async () => {
      await cargo(['build']);
      expect(read('systemd.log')).toEqual([]);
    });

    it('runs the build in a scope with the limit', async () => {
      config({ memoryMax: '8G' });
      expect(await cargo(['build', '-p', 'x'])).toMatchObject({ status: 0, stderr: '' });
      expect(read('systemd.log')).toEqual([
        `${SCOPE} true`,
        `${SCOPE} ${at('bin', 'cargo')} build -p x`,
      ]);
    });

    it('runs without the limit and says so when no scope can be created', async () => {
      config({ memoryMax: '8G' });
      const result = await cargo(['build'], { NO_SCOPE: '1' });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe(
        'cargo-slots: no memory limit, systemd-run cannot create the scope: Failed to connect to bus\n',
      );
      expect(read('cargo.log')).toHaveLength(1);
    });

    it('runs without the limit and says so when systemd-run is missing', async () => {
      config({ memoryMax: '8G' });
      fs.rmSync(at('bin', 'systemd-run'));
      // no /usr/bin: the systemd-run of the machine must not answer
      const result = await cargo(['build'], { PATH: PATH(at('shim'), at('bin')) });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('cargo-slots: no memory limit, systemd-run is missing\n');
      expect(read('cargo.log')).toHaveLength(1);
    });
  });
});
