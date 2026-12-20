// The machine config `$XDG_CONFIG_HOME/gravionlabs/deliver.json`: what depends on the machine, not on the repository
// (`sessions`, read as its old name `machineSessions` too; the keys of the old loop are ignored). A missing file is no error; an unreadable one is wrong input, exit 64.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UsageError } from './gates/result.mts';

export type MachineConfig = {
  /** The file the values come from, named in errors and in the run log. */
  file: string;
  /** The sessions at once of all loops of the machine (the new loop, #1771); `machineSessions` is its old name. */
  sessions?: unknown;
  machineSessions?: unknown;
  /** The GitHub App of the loop's reads (`{ appId, keyFile | keyCommand }`); `DELIVER_APP_*` come first (#1825). */
  app?: unknown;
  /** Repositories the loop reads through pinax besides those of the run's owner: `owner/name` or `owner/*` (#1889). */
  trustedRepos?: unknown;
};

const KEYS = ['sessions', 'machineSessions', 'maxLoad', 'workerEnv', 'app', 'trustedRepos'];
const TRUSTED = /^[\w.-]+\/([\w.-]+|\*)$/;

/** `trustedRepos` of the machine config, lower case; none without one. */
export const trustedRepos = (config?: MachineConfig): string[] =>
  ((config?.trustedRepos as string[] | undefined) ?? []).map((entry) => entry.toLowerCase());

/** `$XDG_CONFIG_HOME/gravionlabs/deliver.json`, `~/.config/…` without it, `%APPDATA%\…` on Windows. */
export function machineConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
  home: string = os.homedir(),
): string {
  if (platform === 'win32' && !env.XDG_CONFIG_HOME)
    return path.join(
      env.APPDATA || path.join(home, 'AppData', 'Roaming'),
      'gravionlabs',
      'deliver.json',
    );
  return path.join(
    env.XDG_CONFIG_HOME || path.join(home, '.config'),
    'gravionlabs',
    'deliver.json',
  );
}

/** The machine config, `undefined` without a file; invalid JSON or an unknown key is a usage error naming the file. */
export function readMachineConfig(file: string = machineConfigPath()): MachineConfig | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new UsageError(`${file} is not readable: ${(error as Error).message}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${file} is not valid JSON: ${(error as Error).message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new UsageError(`${file} is an object with the keys ${KEYS.join(', ')}`);
  const unknown = Object.keys(value).find((key) => !KEYS.includes(key));
  if (unknown !== undefined)
    throw new UsageError(`${file}: unknown key "${unknown}" (known: ${KEYS.join(', ')})`);
  const trusted = (value as MachineConfig).trustedRepos;
  if (
    trusted !== undefined &&
    !(Array.isArray(trusted) && trusted.every((e) => typeof e === 'string' && TRUSTED.test(e)))
  )
    throw new UsageError(
      `${file}: trustedRepos is an array of "owner/name" or "owner/*": ${JSON.stringify(trusted)}`,
    );
  return { file, ...(value as object) };
}
