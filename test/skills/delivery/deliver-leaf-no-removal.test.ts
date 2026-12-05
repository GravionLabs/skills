import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The leaf flow removes nothing on disk and no branch (#1320): the host that made a worker's worktree removes it
// (the loop: worktrees.mts, #1450).
const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const read = (file: string) =>
  readFileSync(path.join(delivery, file), 'utf8').replaceAll('\r\n', '\n');

const LEAF = ['leaf.mts', 'step.mts', 'run-report.mts', 'worker-record.mts', 'skill-path.mts'];

describe('the leaf flow removes no worktree and no branch', () => {
  it('runs no git worktree remove and deletes no branch', () => {
    for (const name of LEAF) {
      const text = read(`deliver/scripts/${name}`);
      expect(text, name).not.toMatch(/'worktree',\s*'remove'/);
      expect(text, name).not.toMatch(/'branch',\s*'(-d|-D|--delete)'/);
      expect(text, name).not.toMatch(/dropBranch\(|removeLeftovers/);
    }
  });

  it('reports no leftover and no "not removed" text', () => {
    for (const name of LEAF) {
      const text = read(`deliver/scripts/${name}`);
      expect(text, name).not.toContain('not removed');
      expect(text, name).not.toContain('leftover');
    }
  });

  it('says in the host verbs that the host removes the worktrees of its workers', () => {
    expect(read('host-poimen/references/host-verbs.md')).toMatch(
      /The host removes the worktrees of its workers/,
    );
  });

  it('says in the adapter how its host removes them', () => {
    expect(read('host-poimen/SKILL.md')).toContain('GravionLabs/poimen#1556');
  });
});
