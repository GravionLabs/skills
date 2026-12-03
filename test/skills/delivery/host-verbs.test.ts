import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const read = (file: string) =>
  readFileSync(path.join(delivery, file), 'utf8').replaceAll('\r\n', '\n');

const VERBS = ['start-worker', 'wait-any'];

const section = (text: string, heading: string) =>
  text.split(/^## /m).find((s) => s.startsWith(`${heading}\n`)) ?? '';
// the ids in backticks of the first column of the table rows
const rowIds = (text: string) => [...text.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((m) => m[1]!);

// every skills/delivery/host-<host>/ folder is the adapter of one host
const adapters = readdirSync(delivery, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('host-'))
  .map((entry) => entry.name);

describe('deliver references/host-verbs.md', () => {
  const reference = read('deliver/references/host-verbs.md');

  it('names the two verbs in the verb table, in this order', () => {
    expect(rowIds(section(reference, 'Verbs'))).toEqual(VERBS);
  });

  it('is linked from the loop and the orchestration reference', () => {
    expect(read('deliver/references/loop.md')).toContain('](host-verbs.md)');
    expect(read('deliver/references/orchestration.md')).toContain('](host-verbs.md)');
  });

  it('gives start-worker an optional repo and refuses a repository the host cannot reach', () => {
    const row = section(reference, 'Verbs')
      .split('\n')
      .find((line) => line.startsWith('| `start-worker`'))!;
    expect(row).toContain('optional `repo` (`<owner>/<repo>`');
    expect(row).toContain('a `repo` the host cannot reach: no handle, report the reason');
    expect(section(reference, 'What a host must offer')).toContain('refuses the start');
  });

  it('says in every adapter how a start with repo works or that it is refused', () => {
    for (const adapter of adapters) {
      const skill = read(`${adapter}/SKILL.md`);
      expect(skill, adapter).toContain('`repo`');
      expect(skill, adapter).toMatch(/refused/);
    }
    const poimen = read('host-poimen/SKILL.md');
    for (const word of ['list_repositories', 'create_space', 'start_agent', 'at most one space']) {
      expect(poimen).toContain(word);
    }
    expect(read('host-claude-code/SKILL.md')).toContain("session's repository");
    expect(read('host-orca/SKILL.md')).toContain('another `repo` is refused');
  });

  it('names the workers of an Objective run: the triage and the loop member (#1280)', () => {
    const closing = section(reference, 'Closing a worker');
    expect(closing).toContain('`#<n> triage`');
    expect(closing).toContain(
      '`#<n> loop` for a loop member that runs `deliver-loop --feature <n>`',
    );
  });

  it('has a mapping row per verb id and a Check section in every host adapter', () => {
    for (const adapter of adapters) {
      const skill = read(`${adapter}/SKILL.md`);
      expect(rowIds(skill), adapter).toEqual(VERBS);
      expect(skill, adapter).toMatch(/^## Check$/m);
    }
  });
});
