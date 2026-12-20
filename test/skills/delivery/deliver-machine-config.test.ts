import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  machineConfigPath,
  readMachineConfig,
  trustedRepos,
} from '../../../skills/delivery/deliver/scripts/machine-config.mts';
import { UsageError } from '../../../skills/delivery/deliver/scripts/gates/result.mts';

// The machine config (#1545): the sessions at once of the loops of one machine.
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

describe('trustedRepos', () => {
  const read = (content: string) =>
    readMachineConfig(machineConfigPath({ XDG_CONFIG_HOME: configDir(content) }));

  it('is a known key, read lower case', () => {
    expect(trustedRepos(read('{"trustedRepos":["Acme/Tools","other/*"]}'))).toEqual([
      'acme/tools',
      'other/*',
    ]);
    expect(trustedRepos(read('{}'))).toEqual([]);
    expect(trustedRepos(undefined)).toEqual([]);
  });

  it.each(['"acme/tools"', '["acme"]', '[1]', '["a/b/c"]', '["*/x"]', '[""]', '{"a":"b/c"}'])(
    'names the file for the wrong value %s',
    (value) => {
      const file = machineConfigPath({ XDG_CONFIG_HOME: configDir(`{"trustedRepos":${value}}`) });
      expect(() => readMachineConfig(file)).toThrow(UsageError);
      expect(() => readMachineConfig(file)).toThrow(file);
    },
  );
});
