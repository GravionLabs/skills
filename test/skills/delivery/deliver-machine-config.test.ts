import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  machineConfigPath,
  readMachineConfig,
  resolveSetting,
} from '../../../skills/delivery/deliver/scripts/machine-config.mts';

// The machine config (#1545): machineSessions, maxLoad and workerEnv per machine.
const dirs: string[] = [];
const configDir = (content?: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'machine-config-'));
  dirs.push(dir);
  if (content !== undefined) {
    mkdirSync(path.join(dir, 'gravionlabs'));
    writeFileSync(path.join(dir, 'gravionlabs', 'deliver.json'), content);
  }
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('machineConfigPath', () => {
  it('uses XDG_CONFIG_HOME, else ~/.config, else APPDATA on Windows', () => {
    expect(machineConfigPath({ XDG_CONFIG_HOME: '/x' }, 'linux', '/h')).toBe(
      path.join('/x', 'gravionlabs', 'deliver.json'),
    );
    expect(machineConfigPath({}, 'linux', '/h')).toBe(
      path.join('/h', '.config', 'gravionlabs', 'deliver.json'),
    );
    expect(machineConfigPath({ APPDATA: '/a' }, 'win32', '/h')).toBe(
      path.join('/a', 'gravionlabs', 'deliver.json'),
    );
  });
});

describe('readMachineConfig', () => {
  it('reads the file below XDG_CONFIG_HOME', () => {
    const dir = configDir('{"machineSessions":2,"workerEnv":{"CARGO_BUILD_JOBS":"4"}}');
    const file = machineConfigPath({ XDG_CONFIG_HOME: dir });
    expect(readMachineConfig(file)).toMatchObject({ file, machineSessions: 2 });
  });

  it('is no error without a file', () => {
    expect(readMachineConfig(machineConfigPath({ XDG_CONFIG_HOME: configDir() }))).toBeUndefined();
  });

  it('names the file for invalid JSON and the key for an unknown key', () => {
    const bad = machineConfigPath({ XDG_CONFIG_HOME: configDir('{nope') });
    expect(() => readMachineConfig(bad)).toThrow(new RegExp(bad.replace(/[\\.]/g, '\\$&')));
    const unknown = machineConfigPath({ XDG_CONFIG_HOME: configDir('{"parallel":2}') });
    expect(() => readMachineConfig(unknown)).toThrow(/parallel/);
    expect(() => readMachineConfig(unknown)).toThrow(unknown);
  });
});

describe('resolveSetting', () => {
  it('orders flag, machine config, repository config, default', () => {
    expect(resolveSetting('3', 2, 4, 4)).toEqual({ value: '3', source: 'flag' });
    expect(resolveSetting(undefined, 2, 4, 4)).toEqual({ value: 2, source: 'machine config' });
    expect(resolveSetting(undefined, undefined, 5, 4)).toEqual({
      value: 5,
      source: 'repository config',
    });
    expect(resolveSetting(undefined, undefined, undefined, 4)).toEqual({
      value: 4,
      source: 'default',
    });
  });
});
