import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const skills = path.resolve(__dirname, '../../../skills');
const read = (rel: string): string => readFileSync(path.join(skills, rel), 'utf8');

const FORBIDDEN_KEYS = ['compatibility', 'chronicle-hints', 'model', 'allowed-tools'];
const lines = (rel: string): string[] => read(rel).split('\n');
const namesAll = (line: string, keys: string[]): boolean =>
  keys.every((k) => line.includes(`\`${k}\``));

const ALLOWED_KEYS = [
  'name',
  'description',
  'license',
  'metadata',
  'disable-model-invocation',
  'user-invocable',
  'context',
  'agent',
];
const GUIDE = 'see site/concepts/skill-frontmatter.md';
const DESCRIPTION_BUDGET = 200;

// the rules of site/concepts/skill-frontmatter.md; each message names the limit and the fix
function frontmatterProblems(file: string, text: string): string[] {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const fm = (match ? (parse(match[1]) ?? {}) : {}) as Record<string, unknown>;
  const problems = Object.keys(fm)
    .filter((k) => !ALLOWED_KEYS.includes(k))
    .map(
      (k) =>
        `${file}: frontmatter key "${k}" is not allowed (allowed: ${ALLOWED_KEYS.join(', ')}); remove it or move it under metadata:, ${GUIDE}`,
    );
  const meta = fm['metadata'] as Record<string, unknown> | undefined;
  if (fm['disable-model-invocation'] === true && meta?.['opencode/autoinvoke'] !== 'false')
    problems.push(
      `${file}: disable-model-invocation: true needs its pair; add metadata: opencode/autoinvoke: 'false', ${GUIDE}`,
    );
  if ('user-invocable' in fm && fm['user-invocable'] !== false)
    problems.push(
      `${file}: user-invocable is written only as false (true is the default); remove the key, ${GUIDE}`,
    );
  const { length } = String(fm['description'] ?? '').trim();
  if (length > DESCRIPTION_BUDGET)
    problems.push(
      `${file}: description has ${length} characters, the budget is ${DESCRIPTION_BUDGET}; move modes and flags to the body or references/help.md, ${GUIDE}`,
    );
  return problems;
}

describe('skill frontmatter of every skill', () => {
  it('holds only the allowed keys and pairs', () => {
    const problems = readdirSync(skills, { recursive: true, encoding: 'utf8' })
      .filter((f) => /^[^/\\]+[/\\][^/\\]+[/\\]SKILL\.md$/.test(f))
      .flatMap((f) => frontmatterProblems(`skills/${f}`, read(f)));
    expect(problems).toEqual([]);
  });

  it('fails a description over the budget with the skill, the length and the budget', () => {
    const fixture = (n: number) => `---\nname: x\ndescription: >\n  ${'a'.repeat(n)}\n---\n`;
    expect(frontmatterProblems('skills/g/x/SKILL.md', fixture(200))).toEqual([]);
    const [problem] = frontmatterProblems('skills/g/x/SKILL.md', fixture(201));
    expect(problem).toMatch(
      /^skills\/g\/x\/SKILL\.md: description has 201 characters, the budget is 200;/,
    );
  });

  it('names the allowed keys and the fix for each violation', () => {
    const fixture =
      '---\nname: x\nmodel: y\ndisable-model-invocation: true\nuser-invocable: true\n---\n';
    const [key, pair, invocable, ...rest] = frontmatterProblems('skills/g/x/SKILL.md', fixture);
    expect(key).toMatch(/"model" is not allowed \(allowed: name, .*\); remove it or move it under/);
    expect(pair).toMatch(/add metadata: opencode\/autoinvoke: 'false'/);
    expect(invocable).toMatch(/only as false .*remove the key/);
    expect(rest).toEqual([]);
  });
});

describe('skill-tooling enforces the skill frontmatter convention', () => {
  it.each([
    [
      'skill-tooling/skill-write/references/skill-writing-rules.md',
      /Forbidden top-level keys \(🔴\)/,
    ],
    ['skill-tooling/skill-write/SKILL.md', /Never .* at top level/],
  ])('%s lists every forbidden key on its forbidden-key rule line', (file, rule) => {
    const line = lines(file).find((l) => rule.test(l));
    expect(line, `${file} has no forbidden-key rule line`).toBeDefined();
    for (const key of FORBIDDEN_KEYS) {
      expect(line, `${file} rule line lacks \`${key}\``).toContain(`\`${key}\``);
    }
  });

  it.each([
    'skill-tooling/skill-audit/references/audit-checklist.md',
    'skill-tooling/skill-audit/SKILL.md',
  ])('%s rates every forbidden top-level key critical', (file) => {
    const line = lines(file).find((l) => namesAll(l, FORBIDDEN_KEYS));
    expect(line, `${file} has no line naming all forbidden keys`).toBeDefined();
    expect(line).toContain('🔴');
  });

  it('skill-audit checklist recommends moving annotations to metadata', () => {
    const line = lines('skill-tooling/skill-audit/references/audit-checklist.md').find((l) =>
      namesAll(l, FORBIDDEN_KEYS),
    );
    expect(line).toMatch(/recommendation: remove, or move annotations to `metadata:`/);
  });

  it('skill-write template frontmatter has only name and description', () => {
    const text = read('skill-tooling/skill-write/assets/skill-template-optimized.md');
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    expect(match).not.toBeNull();
    const keys = [...match![1].matchAll(/^([A-Za-z][\w/-]*):/gm)].map((m) => m[1]);
    expect(keys).toEqual(['name', 'description']);
  });

  it('skill-write sends chronicle-hints to metadata', () => {
    expect(read('skill-tooling/skill-write/references/skill-writing-rules.md')).toMatch(
      /`chronicle-hints` \(move to `metadata:`\)/,
    );
    expect(read('skill-tooling/skill-write/SKILL.md')).toMatch(
      /`chronicle-hints` at top level; annotations go under `metadata`/,
    );
  });

  it('no skill-tooling skill references the stale skill-size-validator.ts', () => {
    for (const file of [
      'skill-tooling/skill-write/SKILL.md',
      'skill-tooling/skill-write/references/skill-writing-rules.md',
      'skill-tooling/skill-audit/SKILL.md',
      'skill-tooling/skill-audit/references/audit-checklist.md',
      'skill-tooling/skill-slim/SKILL.md',
    ]) {
      expect(read(file), file).not.toContain('skill-size-validator.ts');
    }
  });
});
