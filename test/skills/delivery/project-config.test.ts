// `deliver.base` of `.agents/config.json` (#1771): the one key below `deliver` the loop reads.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ConfigError,
  readConfiguredBase,
} from '../../../skills/delivery/deliver/scripts/project-config.mts';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const read = (text?: string) => {
  const root = mkdtempSync(path.join(tmpdir(), 'project-config-'));
  dirs.push(root);
  if (text !== undefined) {
    mkdirSync(path.join(root, '.agents'));
    writeFileSync(path.join(root, '.agents/config.json'), text);
  }
  return readConfiguredBase(root);
};

describe('readConfiguredBase', () => {
  it.each([
    ['no file', undefined, undefined],
    ['no deliver', '{}', undefined],
    ['a base', '{"deliver":{"base":"release/next"}}', 'release/next'],
    [
      'old keys of any type',
      '{"deliver":{"base":"main","requireReady":"yes","parallel":[]}}',
      'main',
    ],
  ])('reads %s', (_, text, base) => {
    expect(read(text)).toBe(base);
  });

  it.each([
    ['a syntax error', '{', /\.agents\/config\.json is not valid JSON/],
    ['an array', '[]', /is not a JSON object/],
    ['null', 'null', /is not a JSON object/],
    ['a deliver string', '{"deliver":"x"}', /deliver is not an object/],
    ['a base number', '{"deliver":{"base":1}}', /deliver\.base is not a string/],
  ])('throws on %s and names the file', (_, text, message) => {
    expect(() => read(text)).toThrow(ConfigError);
    expect(() => read(text)).toThrow(message);
  });
});
