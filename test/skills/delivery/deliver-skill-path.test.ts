// deliver: a worker brief names the skill files of the loop's own installation, in a checkout and in a flat
// installation, so a worker never follows an older copy it finds on disk (#1243).
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  languageSkills,
  SKILL_DIR,
  skillBrief,
  skillFile,
  skillLayout,
} from '../../../skills/delivery/deliver/scripts/skill-path.mts';

const tmp = mkdtempSync(path.join(tmpdir(), 'deliver-skill-path-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function skill(...parts: string[]) {
  mkdirSync(path.join(tmp, ...parts), { recursive: true });
  writeFileSync(path.join(tmp, ...parts, 'SKILL.md'), '---\n---\n');
}

describe('skill files of the deliver installation', () => {
  it('finds the skills of this checkout', () => {
    const root = path.resolve(import.meta.dirname, '../../../skills');
    expect(SKILL_DIR).toBe(path.join(root, 'delivery/deliver'));
    expect(skillLayout()).toEqual({ root, grouped: true });
    expect(skillFile('deliver')).toBe(path.join(root, 'delivery/deliver/SKILL.md'));
    expect(skillFile('code-review')).toBe(path.join(root, 'shared/code-review/SKILL.md'));
    expect(skillFile('no-such-skill')).toBeUndefined();
  });

  it('finds the siblings of a flat installation, never another one', () => {
    const flat = path.join(tmp, 'flat');
    const own = path.join(flat, 'deliver');
    skill('flat', 'deliver');
    skill('flat', 'implementation');
    // an older installation elsewhere on disk
    skill('old', 'delivery', 'deliver');
    expect(skillLayout(own)).toEqual({ root: flat, grouped: false });
    expect(skillFile('deliver', own)).toBe(path.join(flat, 'deliver/SKILL.md'));

    skill('flat', 'github-pull-request');
    skill('flat', 'lessons');
    const brief = skillBrief(
      'deliver',
      '/deliver 7 --base main',
      ['implementation', 'lessons'],
      own,
    );
    const text = brief.join('\n');
    expect(text).toContain(`\`${path.join(flat, 'deliver/SKILL.md')}\` (skill \`deliver\`)`);
    expect(text).toContain(`\`implementation\` \`${path.join(flat, 'implementation/SKILL.md')}\``);
    expect(text).toContain(`\`lessons\` \`${path.join(flat, 'lessons/SKILL.md')}\``);
    expect(text).toContain(
      `any other skill \`<name>\` is the \`<name>/SKILL.md\` of one of \`${flat}\`.`,
    );
    expect(text).toContain('overrides a skill text that points at `~/.claude/skills`');
    expect(text).not.toContain('<group>');
    expect(text).not.toContain(path.join(tmp, 'old'));
    expect(text).toContain('run `/deliver 7 --base main`');
  });

  it('stops on a partial installation instead of sending a worker to search the disk', () => {
    const partial = path.join(tmp, 'partial');
    const own = path.join(partial, 'deliver');
    skill('partial', 'deliver');
    expect(() => skillBrief('deliver', '/deliver 7', ['code-review', 'lessons'], own)).toThrow(
      /lacks the skill code-review, lessons/,
    );
    expect(() => skillBrief('deliver-review', '/deliver-review 7', [], own)).toThrow(
      /lacks the skill deliver-review/,
    );
  });

  it('names each group folder of a checkout', () => {
    const root = path.resolve(import.meta.dirname, '../../../skills');
    const text = skillBrief('deliver', '/deliver 3', ['deliver-review']).join('\n');
    expect(text).toContain(`\`${path.join(root, 'shared')}\``);
    expect(text).toContain(`\`${path.join(root, 'github')}\``);
    expect(text).not.toContain('<group>');
  });
});

describe('language skills of a worker brief (#1962)', () => {
  let count = 0;
  /** An installation of `deliver` without language skills, a worktree and the checkout of the loop. */
  const setup = () => {
    const base = `lang-${++count}`;
    for (const name of ['deliver', 'implementation']) skill(base, 'home', name);
    const at = (...parts: string[]) => path.join(tmp, base, ...parts);
    const own = at('home/deliver');
    const found = () => languageSkills([at('wt'), at('repo')], own);
    const brief = () =>
      skillBrief('deliver', '/deliver 7', ['implementation'], own, found()).join('\n');
    return { at, found, brief, add: (...parts: string[]) => skill(base, ...parts) };
  };

  it('names the skills of the worktree, and no other skill of the project', () => {
    const { add, at, brief } = setup();
    for (const name of ['ts-implementation', 'ts-test', 'implementation', 'verify-app'])
      add('wt/.agents/skills', name);
    const text = brief();
    for (const name of ['ts-implementation', 'ts-test'])
      expect(text).toContain(`\`${name}\` \`${at('wt/.agents/skills', name, 'SKILL.md')}\``);
    expect(text).toContain('before your first edit of a language');
    expect(text).not.toContain(at('wt/.agents/skills/implementation'));
    expect(text).not.toContain('verify-app');
  });

  it('takes the first hit: installation, .agents and .claude of the worktree, then of the checkout', () => {
    const { add, at, found } = setup();
    const places = [
      'repo/.claude/skills',
      'repo/.agents/skills',
      'wt/.claude/skills',
      'wt/.agents/skills',
      'home',
    ];
    for (const place of places) {
      add(place, 'ts-implementation');
      expect([...found()]).toEqual([
        ['ts-implementation', at(place, 'ts-implementation/SKILL.md')],
      ]);
    }
  });

  it('lists a linked skill once and skips a link without a target', () => {
    const { add, at, found } = setup();
    add('wt/.agents/skills', 'ts-test');
    mkdirSync(at('wt/.claude/skills'), { recursive: true });
    symlinkSync(at('wt/.agents/skills/ts-test'), at('wt/.claude/skills/ts-test'), 'dir');
    symlinkSync(at('gone'), at('wt/.claude/skills/go-test'), 'dir');
    expect([...found()]).toEqual([['ts-test', at('wt/.agents/skills/ts-test/SKILL.md')]]);
  });

  it('finds a skill that is only a link', () => {
    const { add, at, found } = setup();
    add('store', 'py-test');
    mkdirSync(at('wt/.claude/skills'), { recursive: true });
    symlinkSync(at('store/py-test'), at('wt/.claude/skills/py-test'), 'dir');
    expect([...found().keys()]).toEqual(['py-test']);
  });

  it('leaves out an old skill only when the new one is found (#1969)', () => {
    const { add, brief } = setup();
    add('wt/.agents/skills', 'rust-test');
    expect(brief()).toContain('`rust-test`');
    add('repo/.claude/skills', 'rs-test');
    expect(brief()).toContain('`rs-test`');
    expect(brief()).not.toContain('`rust-test`');
  });

  it('has no line without a language skill', () => {
    const { found, brief } = setup();
    expect(found().size).toBe(0);
    expect(brief()).not.toContain('Language skills');
  });

  it('finds those of a grouped checkout', () => {
    const root = path.resolve(import.meta.dirname, '../../../skills');
    const found = languageSkills([]);
    expect(found.get('ts-implementation')).toBe(path.join(root, 'ts/ts-implementation/SKILL.md'));
    expect(found.get('rs-test')).toBe(path.join(root, 'rs/rs-test/SKILL.md'));
    expect(found.has('implementation')).toBe(false);
  });
});
