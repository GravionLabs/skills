import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHECK_EVERY_MS,
  type StartResult,
  buildCacheGuard,
  configWrapper,
  sccacheWrapper,
  startServer,
} from '../../../skills/delivery/deliver/scripts/build-cache.mts';

// #1554: the loop starts the shared sccache server itself, so no worker session starts it with its own TMPDIR.
const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'build-cache-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('configWrapper', () => {
  it('reads rustc-wrapper under [build] and as a dotted key', () => {
    expect(configWrapper('[build]\nrustc-wrapper = "sccache"\n')).toBe('sccache');
    expect(
      configWrapper("# cache\n[build]\njobs = 4\nrustc-wrapper = '/usr/bin/sccache' # x\n"),
    ).toBe('/usr/bin/sccache');
    expect(configWrapper('build.rustc-wrapper = "sccache"')).toBe('sccache');
  });

  it('ignores the key in another table', () => {
    expect(configWrapper('[target.x86_64]\nrustc-wrapper = "sccache"\n')).toBeUndefined();
    expect(configWrapper('')).toBeUndefined();
  });
});

describe('sccacheWrapper', () => {
  const cargoHome = (toml?: string): string => {
    const dir = tempDir();
    if (toml !== undefined) writeFileSync(path.join(dir, 'config.toml'), toml);
    return dir;
  };

  it('finds sccache in $CARGO_HOME/config.toml', () => {
    const home = cargoHome('[build]\nrustc-wrapper = "sccache"\n');
    expect(sccacheWrapper({ CARGO_HOME: home }, '/nohome')).toBe('sccache');
  });

  it('lets RUSTC_WRAPPER decide, an empty one turns it off', () => {
    const home = cargoHome('[build]\nrustc-wrapper = "sccache"\n');
    expect(sccacheWrapper({ CARGO_HOME: home, RUSTC_WRAPPER: '' }, '/nohome')).toBeUndefined();
    expect(sccacheWrapper({ CARGO_HOME: home, RUSTC_WRAPPER: '/opt/sccache' }, '/nohome')).toBe(
      '/opt/sccache',
    );
    expect(
      sccacheWrapper({ CARGO_HOME: cargoHome(), CARGO_BUILD_RUSTC_WRAPPER: 'sccache' }, '/nohome'),
    ).toBe('sccache');
  });

  it('is nothing without sccache', () => {
    expect(sccacheWrapper({ CARGO_HOME: cargoHome() }, '/nohome')).toBeUndefined();
    expect(
      sccacheWrapper({ CARGO_HOME: cargoHome('[build]\nrustc-wrapper = "ccache"\n') }, '/nohome'),
    ).toBeUndefined();
  });
});

describe('buildCacheGuard', () => {
  const configured = () => {
    const home = tempDir();
    writeFileSync(path.join(home, 'config.toml'), '[build]\nrustc-wrapper = "sccache"\n');
    return { CARGO_HOME: home, TMPDIR: '/tmp/loop' };
  };

  it('starts the server once a minute at most, with the environment of the loop', () => {
    let now = 0;
    const start = vi.fn<(command: string, env: NodeJS.ProcessEnv) => StartResult>(() => ({
      outcome: 'started',
    }));
    const logs: string[] = [];
    const guard = buildCacheGuard({ env: configured(), start, now: () => now });
    guard((t) => logs.push(t));
    guard((t) => logs.push(t));
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]?.[0]).toBe('sccache');
    expect(start.mock.calls[0]?.[1].TMPDIR).toBe('/tmp/loop');
    expect(logs).toEqual(['sccache server started by the loop (no session starts it)']);
    now = CHECK_EVERY_MS;
    guard((t) => logs.push(t));
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('starts nothing without sccache or when turned off', () => {
    const start = vi.fn<(command: string, env: NodeJS.ProcessEnv) => StartResult>();
    buildCacheGuard({ env: { CARGO_HOME: tempDir() }, start })(() => {});
    buildCacheGuard({ env: { ...configured(), DELIVER_BUILD_CACHE: 'off' }, start })(() => {});
    expect(start).not.toHaveBeenCalled();
  });

  it('logs a failed start once and never throws', () => {
    let now = 0;
    const logs: string[] = [];
    const guard = buildCacheGuard({
      env: configured(),
      start: () => ({ outcome: 'failed', detail: 'not found' }),
      now: () => now,
    });
    guard((t) => logs.push(t));
    now = CHECK_EVERY_MS;
    guard((t) => logs.push(t));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('not found');
  });
});

describe('startServer', () => {
  // a fake sccache that records its environment and answers like the real one
  const fake = (body: string): string => {
    const dir = tempDir();
    const file = path.join(dir, 'sccache');
    writeFileSync(file, `#!/bin/sh\nenv > "${dir}/env"\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const envOf = (command: string) => readFileSync(path.join(path.dirname(command), 'env'), 'utf8');

  it.skipIf(process.platform === 'win32')('sets SCCACHE_IDLE_TIMEOUT=0 unless one is set', () => {
    const command = fake('exit 0');
    expect(startServer(command, { PATH: process.env.PATH, TMPDIR: '/tmp/loop' })).toEqual({
      outcome: 'started',
    });
    expect(envOf(command)).toMatch(/^SCCACHE_IDLE_TIMEOUT=0$/m);
    expect(envOf(command)).toMatch(/^TMPDIR=\/tmp\/loop$/m);
    startServer(command, { PATH: process.env.PATH, SCCACHE_IDLE_TIMEOUT: '900' });
    expect(envOf(command)).toMatch(/^SCCACHE_IDLE_TIMEOUT=900$/m);
  });

  it.skipIf(process.platform === 'win32')('reads "Address in use" as a running server', () => {
    const command = fake(
      'echo "sccache: error: Server startup failed: Address in use" >&2; exit 2',
    );
    expect(startServer(command, { PATH: process.env.PATH })).toEqual({ outcome: 'running' });
  });

  it('reports a missing binary as failed', () => {
    expect(startServer(path.join(tempDir(), 'none'), {}).outcome).toBe('failed');
  });
});
