import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appSettings } from '../../../skills/delivery/deliver/scripts/app-token.mts';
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

// #1552: the GitHub App of the loop from the machine config, so a loop started without a shell finds it.
describe('appSettings with the machine config', () => {
  const noEnv = { DELIVER_APP_ID: '', DELIVER_APP_KEY_FILE: '', DELIVER_APP_KEY_COMMAND: '' };
  const file = '/cfg/gravionlabs/deliver.json';

  it('reads app of the machine config when no DELIVER_APP_* variable is set', () => {
    expect(appSettings(noEnv, { file, app: { appId: 6080927, keyFile: '/k.pem' } }, '/h')).toEqual({
      appId: '6080927',
      keyFile: '/k.pem',
      keyCommand: undefined,
      from: 'machine config',
    });
    expect(
      appSettings({}, { file, app: { appId: '7', keyCommand: 'pass show app' } }, '/h'),
    ).toMatchObject({ appId: '7', keyCommand: 'pass show app', from: 'machine config' });
  });

  it('resolves a keyFile with ~/ below the home directory', () => {
    expect(appSettings({}, { file, app: { appId: '7', keyFile: '~/x.pem' } }, '/h')?.keyFile).toBe(
      path.join('/h', 'x.pem'),
    );
  });

  it('lets the environment win over the machine config', () => {
    const env = { DELIVER_APP_ID: '1', DELIVER_APP_KEY_FILE: '/env.pem' };
    expect(appSettings(env, { file, app: { appId: '7', keyFile: '/m.pem' } }, '/h')).toEqual({
      appId: '1',
      keyFile: '/env.pem',
      keyCommand: undefined,
      from: 'environment',
    });
  });

  it('is nothing without app in either source', () => {
    expect(appSettings(noEnv, { file }, '/h')).toBeUndefined();
    expect(appSettings(noEnv, undefined, '/h')).toBeUndefined();
  });

  it.each([
    ['no object', 'x'],
    ['no appId', { keyFile: '/k' }],
    ['no key', { appId: '1' }],
    ['both keys', { appId: '1', keyFile: '/k', keyCommand: 'c' }],
    ['an unknown key', { appId: '1', keyFile: '/k', key: 'pem' }],
  ])('names the file for %s', (_, app) => {
    expect(() => appSettings(noEnv, { file, app }, '/h')).toThrow(file);
  });

  it('accepts app as a key of the file', () => {
    const dir = configDir('{"app":{"appId":"7","keyFile":"/k.pem"}}');
    const config = readMachineConfig(machineConfigPath({ XDG_CONFIG_HOME: dir }));
    expect(appSettings(noEnv, config, '/h')).toMatchObject({ appId: '7', keyFile: '/k.pem' });
  });
});
