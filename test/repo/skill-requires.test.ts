import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// A skill that names a path of another skill states it in metadata.requires, see
// site/concepts/skill-frontmatter.md. An install reports the requirements it lacks.
const SKILLS = path.resolve(__dirname, '../../skills');
const TEXT = /\.(md|ps1|psm1|mts|mjs|cjs|ts|js|json|ya?ml|sh|py|txt)$/;

const dirs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

/**
 * The ways a text names a path of the skill `name`: `<name>/scripts/…` (also references, templates,
 * assets, SKILL.md) after any prefix, the folder itself (`../<name>`, `skills/<group>/<name>`) and the
 * placeholder `<<name>-dir>`.
 */
const pathOf = (name: string, groups: string): RegExp =>
  new RegExp(
    [
      `(?<![\\w-])${name}/(?:scripts|references|templates|assets|SKILL\\.md)(?![\\w-])`,
      `(?:\\.\\./|skills/)(?:(?:${groups})/)?${name}(?![\\w-])`,
      `<${name}[ -]dir>`,
    ].join('|'),
  );

function requirementProblems(root: string): string[] {
  const groups = dirs(root);
  const skills = groups.flatMap((g) => dirs(path.join(root, g)).map((name) => ({ g, name })));
  const patterns = skills.map(({ name }) => ({ name, re: pathOf(name, groups.join('|')) }));
  const problems: string[] = [];
  for (const { g, name } of skills) {
    const dir = path.join(root, g, name);
    const skill = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skill)?.[1] ?? '';
    const meta = (parse(front) as { metadata?: Record<string, unknown> } | null)?.metadata;
    const stated = String(meta?.['requires'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    // the installer reads the value without a YAML parser
    if (meta && 'requires' in meta && !/^ +requires: [a-z0-9-]+(, [a-z0-9-]+)*\r?$/m.test(front))
      problems.push(`${name}: write metadata.requires as one line "a, b" without quotes`);
    for (const r of stated)
      if (r === name || !skills.some((s) => s.name === r))
        problems.push(`${name}: metadata.requires names "${r}", which is no other skill`);

    const found = new Map<string, string>();
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
      if (!TEXT.test(file)) continue;
      readFileSync(path.join(dir, file), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const p of patterns)
            if (p.name !== name && !found.has(p.name) && p.re.test(line))
              found.set(p.name, `${file.replaceAll('\\', '/')}:${i + 1}`);
        });
    }
    for (const [other, at] of found)
      if (!stated.includes(other))
        problems.push(`${name}: ${at} names a path of "${other}"; add it to metadata.requires`);
  }
  return problems;
}

describe('metadata.requires', () => {
  let root: string;
  const write = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  const skill = (rel: string, requires?: string, body = '') =>
    write(
      `${rel}/SKILL.md`,
      `---\nname: ${path.basename(rel)}\n${requires ? `metadata:\n  requires: ${requires}\n` : ''}---\n${body}\n`,
    );

  beforeAll(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'requires-'));
    skill('shared/base');
    skill('shared/other');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('every skill of this repository states what it names', () => {
    expect(requirementProblems(SKILLS)).toEqual([]);
  });

  it.each([
    ['a sibling path', '../base/scripts/A.ps1'],
    ['a path through the group', '../../shared/base/references/a.md'],
    ['the folder of the skill', 'the folder `../base` of it'],
    ['an installed path', 'pwsh .claude/skills/base/scripts/A.ps1'],
    ['a bare skill path', 'see `base/references/a.md`'],
    ['a placeholder', 'pwsh <base-dir>/scripts/A.ps1'],
  ])('reports %s without the requirement, and accepts it with it', (_, text) => {
    skill('lang/user', undefined, text);
    expect(requirementProblems(root)).toEqual([
      'user: SKILL.md:4 names a path of "base"; add it to metadata.requires',
    ]);
    skill('lang/user', 'base', text);
    expect(requirementProblems(root)).toEqual([]);
  });

  it('looks into every file of a skill', () => {
    skill('lang/user', 'base');
    write('lang/user/scripts/deep/x.mts', "import '../../../../shared/other/scripts/y.mts';\n");
    expect(requirementProblems(root)).toEqual([
      'user: scripts/deep/x.mts:1 names a path of "other"; add it to metadata.requires',
    ]);
    rmSync(path.join(root, 'lang/user/scripts'), { recursive: true });
  });

  it('rejects an unknown name and a quoted value', () => {
    skill('lang/user', "'base, gone'");
    expect(requirementProblems(root)).toEqual([
      'user: write metadata.requires as one line "a, b" without quotes',
      'user: metadata.requires names "gone", which is no other skill',
    ]);
  });
});
