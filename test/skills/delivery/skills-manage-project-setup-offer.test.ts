import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const skillDir = path.resolve(__dirname, '../../../skills/delivery/skills-manage');
const read = (p: string) => fs.readFileSync(path.join(skillDir, p), 'utf8');
const skill = read('SKILL.md');
const groups = JSON.parse(read('scripts/groups.json')) as Record<string, string[]>;

describe('skills-manage offers project-setup after an install', () => {
  it('SKILL.md stays within 100 lines', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('project-setup is in the group shared', () => {
    expect(groups.shared.includes('project-setup')).toBe(true);
  });
});
