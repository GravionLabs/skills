import * as fs from 'fs';
import * as path from 'path';

const dir = path.resolve(__dirname, '../../../skills/shared/agents-md');
const read = (p: string): string => fs.readFileSync(path.join(dir, p), 'utf8');
const lineCount = (s: string): number => s.trimEnd().split(/\r?\n/).length;

const BUDGET = 8000;
const SECTIONS = ['Checks', 'Repo rules', 'Code style', 'Footguns'];

describe('agents-md', () => {
  const skill = read('SKILL.md');

  it('SKILL.md is at most 100 lines', () => {
    expect(lineCount(skill)).toBeLessThanOrEqual(100);
  });

  it.each([
    'What may stand in an AGENTS.md',
    'Root file',
    'File in a folder',
    'Moving away from reference files',
  ])('has the section %s', (heading) => {
    expect(skill).toMatch(new RegExp(`^## ${heading}$`, 'm'));
  });

  it.each(['references/audit.md', 'templates/AGENTS.md'])('ships and links %s', (f) => {
    expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
    expect(skill).toContain(f);
  });

  describe('templates/AGENTS.md', () => {
    const tpl = read('templates/AGENTS.md');

    it('is within the budget', () => {
      expect(tpl.length).toBeLessThanOrEqual(BUDGET);
    });

    it.each(SECTIONS)('has the section %s', (s) => {
      expect(tpl).toMatch(new RegExp(`^## ${s}$`, 'm'));
    });
  });
});
