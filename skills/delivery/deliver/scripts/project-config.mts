// The one reader of the project config `.agents/config.json` for every script of `deliver` (#1650). No file means the
// defaults; a file that cannot be read, is not a JSON object or holds a wrong type in a key the scripts read is a
// `ConfigError` that names the file, so a gate answers `fail` and the loop ends with exit 64. `resolve-model.mts`
// reads its own layers and is the one exception.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const CONFIG_FILE = '.agents/config.json';

/** The config of a checkout as the scripts read it; other keys stay as written. */
export type ProjectConfig = {
  /** The gate command of the repository (`implementation`, `references/gate.md`); `false`: none. */
  gate?: string | false;
  deliver?: {
    base?: string;
    harness?: string;
    tracker?: string;
    protectedPaths?: string[];
    noChecks?: unknown;
    handoverMinutes?: number;
    waitMinutes?: number;
    requireReady?: boolean;
    /** The loop also merges protected paths and workflow changes (#1728); read at the merge base. */
    mergeProtected?: boolean;
    parallel?: unknown;
    workerEnv?: unknown;
    maxSessions?: unknown;
    machineSessions?: unknown;
    maxLoad?: unknown;
    review?: unknown;
    retro?: unknown;
    verifierPaths?: unknown;
    testPaths?: unknown;
    baselinePaths?: unknown;
  };
};

/** An unreadable or invalid project config. Not a `UsageError`: a gate answers `fail`. */
export class ConfigError extends Error {
  override name = 'ConfigError';
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The config in `text` (`undefined` is no file); throws a `ConfigError` naming `file` and the problem. */
export function parseProjectConfig(text: string | undefined, file = CONFIG_FILE): ProjectConfig {
  if (text === undefined) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${file} is not valid JSON: ${(error as Error).message.split('\n')[0]}`);
  }
  if (!isObject(value)) throw new ConfigError(`${file} is not a JSON object`);
  if (value.gate !== undefined && value.gate !== false && typeof value.gate !== 'string')
    throw new ConfigError(`${file}: gate is not a string or false`);
  const { deliver } = value;
  if (deliver === undefined) return value as ProjectConfig;
  if (!isObject(deliver)) throw new ConfigError(`${file}: deliver is not an object`);
  for (const key of ['tracker', 'base'])
    if (deliver[key] !== undefined && typeof deliver[key] !== 'string')
      throw new ConfigError(`${file}: deliver.${key} is not a string`);
  for (const key of ['requireReady', 'mergeProtected'])
    if (deliver[key] !== undefined && typeof deliver[key] !== 'boolean')
      throw new ConfigError(`${file}: deliver.${key} is not a boolean`);
  const paths = deliver.protectedPaths;
  if (paths !== undefined && !(Array.isArray(paths) && paths.every((e) => typeof e === 'string')))
    throw new ConfigError(`${file}: deliver.protectedPaths is not a list of strings`);
  return value as ProjectConfig;
}

/** The config of the checkout at `root`: the defaults without the file, else `parseProjectConfig`. */
export function readProjectConfig(root: string): ProjectConfig {
  const file = path.join(root, CONFIG_FILE);
  let text: string | undefined;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new ConfigError(`${CONFIG_FILE} cannot be read: ${(error as Error).message}`);
  }
  return parseProjectConfig(text);
}

/** The config at the commit `sha` through the tracker (`fileAt`). */
export function projectConfigAt(
  tracker: { fileAt(sha: string, file: string): string | undefined },
  sha: string,
): ProjectConfig {
  return parseProjectConfig(tracker.fileAt(sha, CONFIG_FILE));
}
