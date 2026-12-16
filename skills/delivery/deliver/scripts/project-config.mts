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
  const value = parseObject(text, file);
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

/** The JSON object in `text`; else a `ConfigError` naming `file`. */
function parseObject(text: string, file: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${file} is not valid JSON: ${(error as Error).message.split('\n')[0]}`);
  }
  if (!isObject(value)) throw new ConfigError(`${file} is not a JSON object`);
  return value;
}

/** The text of the config of the checkout at `root`, `undefined` without the file. */
function readText(root: string): string | undefined {
  try {
    return readFileSync(path.join(root, CONFIG_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new ConfigError(`${CONFIG_FILE} cannot be read: ${(error as Error).message}`);
  }
}

/** The config of the checkout at `root`: the defaults without the file, else `parseProjectConfig`. */
export function readProjectConfig(root: string): ProjectConfig {
  return parseProjectConfig(readText(root));
}

/**
 * `deliver.base` of the checkout at `root`, all the new loop reads besides `models` (#1771). The other keys below
 * `deliver` are the old loop's: ignored without a warning, whatever their type (#1772). An unreadable file, one that is
 * no JSON object, a `deliver` that is no object or a `base` that is no string is a `ConfigError`.
 */
export function readConfiguredBase(root: string): string | undefined {
  const text = readText(root);
  if (text === undefined) return undefined;
  const { deliver } = parseObject(text, CONFIG_FILE);
  if (deliver === undefined) return undefined;
  if (!isObject(deliver)) throw new ConfigError(`${CONFIG_FILE}: deliver is not an object`);
  if (deliver.base !== undefined && typeof deliver.base !== 'string')
    throw new ConfigError(`${CONFIG_FILE}: deliver.base is not a string`);
  return deliver.base;
}

/** The config at the commit `sha` through the tracker (`fileAt`). */
export function projectConfigAt(
  tracker: { fileAt(sha: string, file: string): string | undefined },
  sha: string,
): ProjectConfig {
  return parseProjectConfig(tracker.fileAt(sha, CONFIG_FILE));
}
