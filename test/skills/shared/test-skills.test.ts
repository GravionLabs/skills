import * as fs from 'fs';
import * as path from 'path';

const packages = path.resolve(__dirname, '../../../skills');
const langs = ['ts', 'py', 'cs', 'rs', 'ng', 'kt', 'swift'];
const read = (rel: string) => fs.readFileSync(path.join(packages, rel), 'utf-8');
// the C# skills are in the group of their platform
const groupOf = (l: string) => (l === 'cs' ? 'dotnet' : l);
const testSkill = (l: string) => read(`${groupOf(l)}/${l}-test/SKILL.md`);

// walk every SKILL.md and reference of all packages
const allFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? allFiles(p) : p.endsWith('.md') ? [p] : [];
  });

describe('language test skills (#771)', () => {
  it('the "never the full suite" rule is written only in implementation', () => {
    const hits = allFiles(packages)
      .filter((f) => /never the full suite/.test(fs.readFileSync(f, 'utf-8')))
      .map((f) => path.relative(packages, f));
    expect(hits).toEqual(['shared/implementation/SKILL.md']);
  });

  it.each(langs)('%s-test keeps one targeted-run line', (l) => {
    const lines = testSkill(l)
      .split('\n')
      .filter((x) => x.includes('Targeted run'));
    expect(lines).toHaveLength(1);
  });

  it.each(langs)('%s-test description contains "Use"', (l) => {
    const fm = /^---\n([\s\S]*?)\n---/.exec(testSkill(l))![1];
    expect(fm).toMatch(/\bUse\b/);
  });
});

describe('language skills: triggers (#784)', () => {
  it.each(langs)('%s-implementation description contains "Use when"', (l) => {
    const fm = /^---\n([\s\S]*?)\n---/.exec(read(`${groupOf(l)}/${l}-implementation/SKILL.md`))![1];
    expect(fm).toMatch(/Use when/);
  });
});

describe('language test skills: review rules (#1387)', () => {
  const reviewRules = (l: string) =>
    testSkill(l)
      .split(/^## Review rules$/m)
      .slice(1);

  // the section is optional: `code-review` skips a `-test` skill without it
  it.each([...langs, 'go'])(
    '%s-test: a Review rules section points to references that exist and lists red and yellow rules',
    (l) => {
      const sections = reviewRules(l);
      expect(sections.length).toBeLessThanOrEqual(1);
      for (const section of sections) {
        const own = section.split(/^## /m)[0];
        const pointers = [...own.matchAll(/`([\w-]+)` `(references\/[\w-]+\.md)`/g)];
        const missing = pointers
          .map(([, skill, ref]) => path.join('shared', skill, ref))
          .filter((p) => !fs.existsSync(path.join(packages, p)));
        expect(missing).toEqual([]);
        const rules = own.split('\n').filter((line) => line.startsWith('- '));
        expect(rules.length).toBeGreaterThan(0);
        expect(rules.filter((r) => !/^- (🔴|🟡) /u.test(r))).toEqual([]);
      }
    },
  );
});
