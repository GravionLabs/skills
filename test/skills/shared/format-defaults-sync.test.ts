import * as fs from 'node:fs';
import * as path from 'node:path';

// The `## Format` section of every <lang>-implementation skill spells the default commands of Format-Changed.ps1;
// this test keeps both in sync. It reads the `$defaults` table of the script as text (no pwsh): that the script really
// runs a step's commands is pinned per step shape by the defaults table of format-changed.test.ts (ts, ng, go, Biome) and
// for py by format-changed-detect.test.ts; dotnet and rust are rows of the same table, pinned here only.
const PACKAGES = path.resolve(__dirname, '../../../skills');
const SCRIPT = path.join(PACKAGES, 'shared/implementation/scripts/Format-Changed.ps1');
const LANGS = ['ts', 'ng', 'py', 'dotnet', 'rust', 'go'];

const sectionLines = (lang: string): string[] => {
  const skill = fs.readFileSync(
    path.join(PACKAGES, `${lang}/${lang}-implementation/SKILL.md`),
    'utf8',
  );
  const section = /^## Format$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(skill)?.[1] ?? '';
  return section.split('\n').filter((l) => l.trim());
};
const line = (lang: string, label: string): string =>
  sectionLines(lang).find((l) => l.startsWith(`- ${label}`)) ?? '';
// the backticked commands of a line, in order (only those with {files}: `biome.json[c]` is a file name)
const commands = (text: string): string[] =>
  [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((c) => c.includes('{files}'));

type Mode = 'Format' | 'Check';
// the quoted strings of `<Mode> = @('a', 'b')` in one step line of the script
const stepCommands = (step: string, mode: Mode): string[] => {
  const list = new RegExp(`\\b${mode} = @\\(([^)]*)\\)`).exec(step)?.[1] ?? '';
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]);
};

const script = fs.readFileSync(SCRIPT, 'utf8');
// `$defaults = @{ <lang> = @( @{ Tool = ...; Format = @(...); Check = @(...) }, ... ) ... }`: the step lines per language key
const plainSteps: Record<string, string[]> = {};
{
  const table = /^\$defaults = @\{$([\s\S]*?)^\}$/m.exec(script)?.[1] ?? '';
  let lang = '';
  for (const l of table.split('\n')) {
    const key = /^\s*(\w+)\s*=\s*@\(/.exec(l);
    if (key) lang = key[1];
    else if (lang && /@\{ Tool = /.test(l)) plainSteps[lang] = [...(plainSteps[lang] ?? []), l];
  }
}
// a Biome project replaces the steps of the languages in the foreach with the single biome step
const biomeLangs = (/foreach \(\$lang in ([^)]*)\)/.exec(script)?.[1] ?? '')
  .split(',')
  .map((s) => s.trim().replace(/'/g, ''));
const biomeStep = script.split('\n').find((l) => l.includes("@{ Tool = 'biome'")) ?? '';
const defaults = (lang: string, biome: boolean, mode: Mode): string[] =>
  (biome && biomeLangs.includes(lang) ? [biomeStep] : (plainSteps[lang] ?? [])).flatMap((s) =>
    stepCommands(s, mode),
  );

// an oxc project (ADR 0006): the oxfmt and oxlint step lines, plus the eslint template step of ng
const oxcLine = (tool: string) =>
  script
    .split('\n')
    .find((l) => l.includes(`= @{ Tool = '${tool}'`) || l.includes(`+= @{ Tool = '${tool}'`)) ?? '';
const oxcSteps = (lang: string): string[] => [
  oxcLine('oxfmt'),
  oxcLine('oxlint'),
  ...(lang === 'ng'
    ? [script.split('\n').find((l) => l.includes("$defaults['ng'] += @{ Tool = 'eslint'")) ?? '']
    : []),
];

describe('## Format sections match the Format-Changed.ps1 defaults', () => {
  it.each(['ts', 'ng'])('%s: the oxc project line equals the oxc steps', (lang) => {
    const all = commands(line(lang, 'oxc project'));
    const steps = oxcSteps(lang);
    expect(steps.every((s) => s)).toBe(true);
    const format = steps.flatMap((s) => stepCommands(s, 'Format'));
    const check = steps.flatMap((s) => stepCommands(s, 'Check'));
    expect(all).toEqual([...format, ...check]);
  });

  it('reads a defaults table from the script', () => {
    expect(Object.keys(plainSteps).sort()).toEqual([...LANGS].sort());
    expect(biomeLangs).toEqual(['ts', 'ng']);
    expect(stepCommands(biomeStep, 'Format')).toHaveLength(1);
  });

  it.each(LANGS)('%s: Format and Check (read-only) lines equal the script defaults', (lang) => {
    const format = commands(line(lang, 'Format:'));
    const check = commands(line(lang, 'Check (read-only):'));
    expect(format.length).toBeGreaterThan(0);
    expect(check.length).toBeGreaterThan(0);
    expect(format).toEqual(defaults(lang, false, 'Format'));
    expect(check).toEqual(defaults(lang, false, 'Check'));
  });

  it.each(LANGS)('%s: a Biome project line exactly when the biome default applies', (lang) => {
    if (!biomeLangs.includes(lang)) {
      expect(line(lang, 'Biome project')).toBe('');
      return;
    }
    const [format, check, ...rest] = commands(line(lang, 'Biome project'));
    expect(rest).toEqual([]);
    expect([format]).toEqual(defaults(lang, true, 'Format'));
    expect([check]).toEqual(defaults(lang, true, 'Check'));
  });
});
