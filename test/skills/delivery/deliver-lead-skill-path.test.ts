// deliver-lead: a worker brief names the skill files of the lead's own installation, in a checkout and in a flat
// installation, so a worker never follows an older copy it finds on disk (#1243).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  LEAD_SKILL_DIR,
  skillBrief,
  skillFile,
  skillLayout,
} from '../../../skills/delivery/deliver-lead/scripts/skill-path.mts';
import { commandOf } from '../../../skills/delivery/deliver/scripts/process-host.mts';

const tmp = mkdtempSync(path.join(tmpdir(), 'lead-skill-path-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function skill(...parts: string[]) {
  mkdirSync(path.join(tmp, ...parts), { recursive: true });
  writeFileSync(path.join(tmp, ...parts, 'SKILL.md'), '---\n---\n');
}

describe('skill files of the lead installation', () => {
  it('finds the skills of this checkout', () => {
    const root = path.resolve(import.meta.dirname, '../../../skills');
    expect(LEAD_SKILL_DIR).toBe(path.join(root, 'delivery/deliver-lead'));
    expect(skillLayout()).toEqual({ root, grouped: true });
    expect(skillFile('deliver')).toBe(path.join(root, 'delivery/deliver/SKILL.md'));
    expect(skillFile('code-review')).toBe(path.join(root, 'shared/code-review/SKILL.md'));
    expect(skillFile('no-such-skill')).toBeUndefined();
  });

  it('finds the siblings of a flat installation, never another one', () => {
    const flat = path.join(tmp, 'flat');
    const lead = path.join(flat, 'deliver-lead');
    skill('flat', 'deliver-lead');
    skill('flat', 'deliver');
    skill('flat', 'implementation');
    // an older installation elsewhere on disk
    skill('old', 'delivery', 'deliver');
    expect(skillLayout(lead)).toEqual({ root: flat, grouped: false });
    expect(skillFile('deliver', lead)).toBe(path.join(flat, 'deliver/SKILL.md'));

    const brief = skillBrief(
      'deliver',
      '/deliver 7 --base main',
      ['implementation', 'github-pull-request'],
      lead,
    );
    const text = brief.join('\n');
    expect(text).toContain(`${path.join(flat, 'deliver/SKILL.md')} (skill \`deliver\`)`);
    expect(text).toContain(`\`implementation\` ${path.join(flat, 'implementation/SKILL.md')}`);
    // a skill the installation lacks is not named with a path that does not exist
    expect(text).not.toContain('`github-pull-request` ');
    expect(text).toContain(`any other \`<name>\` ${path.join(flat, '<name>/SKILL.md')}`);
    expect(text).not.toContain(path.join(tmp, 'old'));
    // the loop still reads the slash command from the brief
    expect(commandOf(text)).toBe('/deliver 7 --base main');
  });
});
