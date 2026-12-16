// The one key of the project config `.agents/config.json` the loop reads besides `models`: `deliver.base` (#1771). The
// other keys below `deliver` are ignored without a warning, whatever their type.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const CONFIG_FILE = '.agents/config.json';

/** An unreadable or invalid project config: the loop ends with exit 64. */
export class ConfigError extends Error {
  override name = 'ConfigError';
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * `deliver.base` of the checkout at `root`. An unreadable file, one that is no JSON object, a `deliver` that is no object
 * or a `base` that is no string is a `ConfigError`.
 */
export function readConfiguredBase(root: string): string | undefined {
  let text: string;
  try {
    text = readFileSync(path.join(root, CONFIG_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new ConfigError(`${CONFIG_FILE} cannot be read: ${(error as Error).message}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(
      `${CONFIG_FILE} is not valid JSON: ${(error as Error).message.split('\n')[0]}`,
    );
  }
  if (!isObject(value)) throw new ConfigError(`${CONFIG_FILE} is not a JSON object`);
  const { deliver } = value;
  if (deliver === undefined) return undefined;
  if (!isObject(deliver)) throw new ConfigError(`${CONFIG_FILE}: deliver is not an object`);
  if (deliver.base !== undefined && typeof deliver.base !== 'string')
    throw new ConfigError(`${CONFIG_FILE}: deliver.base is not a string`);
  return deliver.base;
}
