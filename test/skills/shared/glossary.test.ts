import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string): string => fs.readFileSync(path.join(root, p), 'utf8');
const lineCount = (s: string): number => s.trimEnd().split(/\r?\n/).length;

describe('glossary', () => {
  const skill = read('skills/shared/glossary/SKILL.md');

  it('SKILL.md is at most 100 lines and named glossary', () => {
    expect(lineCount(skill)).toBeLessThanOrEqual(100);
    expect(skill).toMatch(/^name: glossary$/m);
  });

  it('ships the format reference', () => {
    expect(fs.existsSync(path.join(root, 'skills/shared/glossary/references/format.md'))).toBe(
      true,
    );
  });

  it('is registered in the group lists and the trigger evals', () => {
    expect(read('skills/delivery/skills-manage/scripts/groups.json')).toContain('"glossary"');
    expect(read('.claude-plugin/marketplace.json')).toContain('glossary');
    expect(read('README.md')).toContain('`glossary`');
    const evals = JSON.parse(read('evals/skill-triggers.json')) as { skill: string }[];
    expect(evals.some((e) => e.skill === 'glossary')).toBe(true);
  });
});

describe('grill-me --docs', () => {
  const grill = read('skills/delivery/grill-me/SKILL.md');
  it('has the flag --docs', () => {
    expect(grill).toContain('--docs');
  });
});

describe.each([
  ['planner', 'skills/delivery/planner/SKILL.md'],
  ['code-review', 'skills/shared/code-review/SKILL.md'],
  ['github-pull-request', 'skills/github/github-pull-request/SKILL.md'],
])('%s, which reads GLOSSARY.md', (_name, file) => {
  const s = read(file);
  it('stays within 100 lines', () => {
    expect(lineCount(s)).toBeLessThanOrEqual(100);
  });
});
