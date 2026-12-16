// deliver: a worker brief names the skill files of the loop's own installation, in a checkout and in a flat
// installation, so a worker never follows an older copy it finds on disk (#1243); a review brief holds them (#1804).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  SKILL_DIR,
  reviewBrief,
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

describe('reviewBrief (#1804)', () => {
  it('holds every reference deliver-review and code-review load, so the reviewer reads none', () => {
    const brief = reviewBrief('/deliver-review 1 --base main').join('\n\n');
    for (const skill of ['deliver-review', 'code-review']) {
      // a reference of another skill is named after it, like `implementation` `references/x.md`
      const text = readFileSync(skillFile(skill)!, 'utf8');
      const named = text.match(/(?<!`[\w-]+` `)references\/[\w-]+\.md/g) ?? [];
      // the runner contract is the result of a standalone code-review, not of deliver-review
      for (const ref of new Set(named.filter((r) => r !== 'references/reviewer-contract.md')))
        expect(brief).toContain(`# \`${skill}\` \`${ref}\``);
    }
    expect(brief).toContain('# `implementation` `references/no-background-persistence.md`');
  });
});
