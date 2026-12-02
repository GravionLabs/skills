import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// deliver-lead removes nothing on disk and no branch (#1320): the host that made a worker's worktree removes it.
const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
const read = (file: string) =>
  readFileSync(path.join(delivery, file), 'utf8').replaceAll('\r\n', '\n');

const scripts = path.join(delivery, 'deliver-lead/scripts');
const SCRIPTS = readdirSync(scripts).filter((name) => name.endsWith('.mts'));

describe('deliver-lead removes no worktree and no branch', () => {
  it('has no cleanup module', () => {
    expect(existsSync(path.join(scripts, 'cleanup.mts'))).toBe(false);
  });

  it('runs no git worktree remove and deletes no branch', () => {
    for (const name of SCRIPTS) {
      const text = read(`deliver-lead/scripts/${name}`);
      expect(text, name).not.toMatch(/'worktree',\s*'remove'/);
      expect(text, name).not.toMatch(/'branch',\s*'(-d|-D|--delete)'/);
      expect(text, name).not.toMatch(/dropBranch\(|removeLeftovers/);
    }
  });

  it('reports no leftover and no "not removed" text', () => {
    for (const name of SCRIPTS) {
      const text = read(`deliver-lead/scripts/${name}`);
      expect(text, name).not.toContain('not removed');
      expect(text, name).not.toContain('leftover');
    }
  });

  it('has no "Cleaning up" section in the leaf reference', () => {
    expect(read('deliver-lead/references/leaf.md')).not.toMatch(/^## Cleaning up$/m);
    expect(read('deliver-lead/references/tree.md')).not.toMatch(/^## Cleaning up$/m);
  });

  it('says in the host verbs that the host removes the worktrees of its workers', () => {
    expect(read('deliver/references/host-verbs.md')).toMatch(
      /The host removes the worktrees of its workers/,
    );
  });

  it('says in each adapter how its host removes them, or that a person does', () => {
    expect(read('host-poimen/SKILL.md')).toContain('GravionLabs/poimen#1556');
    expect(read('host-claude-code/SKILL.md')).toContain('`git worktree unlock <path>`');
    expect(read('host-orca/SKILL.md')).toContain('a person removes');
  });
});
