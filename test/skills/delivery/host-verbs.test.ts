import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const read = (file: string) =>
  readFileSync(path.join(delivery, file), 'utf8').replaceAll('\r\n', '\n');

const VERBS = ['start-worker', 'wait-any'];

// the ids in backticks of the first column of the table rows
const rowIds = (text: string) => [...text.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((m) => m[1]!);

// every skills/delivery/host-<host>/ folder is the adapter of one host
const adapters = readdirSync(delivery, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('host-'))
  .map((entry) => entry.name);

describe('host adapters', () => {
  it('has host-poimen as its one adapter (#1461)', () => {
    expect(adapters).toEqual(['host-poimen']);
  });

  it('has a mapping row per verb id, in this order', () => {
    for (const adapter of adapters)
      expect(rowIds(read(`${adapter}/SKILL.md`)), adapter).toEqual(VERBS);
  });
});
