// The design rules of the py, kt and swift implementation skills (#2016).
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const schema = JSON.parse(read('skills/shared/code-review/schema/review.schema.json'));
const validate = new Ajv2020({ strict: false }).compile(schema);
const section = (text: string, name: string) =>
  text.split(new RegExp(`^## ${name}$`, 'm'))[1]?.split(/^## /m)[0] ?? '';
const fixture = (name: string) => JSON.parse(read(`evals/code-review/design-${name}.json`));

describe.each(['py', 'kt', 'swift'])('%s design rules', (lang) => {
  const dir = `skills/${lang}/${lang}-implementation`;

  it('design.md has rules and a check within 60 lines', () => {
    const rules = read(`${dir}/references/design.md`);
    expect(rules.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    expect(rules.match(/^## .+$/gm)).toEqual(['## Rules', '## Check']);
  });

  it('SKILL.md says in one line when to read it and names the shared one', () => {
    const lines = section(read(`${dir}/SKILL.md`), 'Design')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0].match(/references\/design\.md/g)).toHaveLength(2);
    expect(lines[0].match(/`implementation`/g)).toHaveLength(1);
  });

  it('has blocking and note rules for the design', () => {
    const rules = section(read(`${dir}/SKILL.md`), 'Review rules');
    expect(rules.match(/^- 🔴 .*(import|domain).*$/gm)).not.toBeNull();
    expect(rules.match(/^- 🟡 .*(seam|public).*$/gm)).not.toBeNull();
  });
});

describe.each([
  ['py-import-work', 'py-import-clean'],
  ['kt-domain-android', 'kt-domain-clean'],
  ['swift-domain-uikit', 'swift-domain-clean'],
])('eval cases %s and %s', (broken, kept) => {
  it('one diff blocks on a line it adds, the other does not', () => {
    const bad = fixture(broken);
    const good = fixture(kept);
    expect(validate(bad.expected)).toBe(true);
    expect(validate(good.expected)).toBe(true);
    expect(bad.expected.blocking).toHaveLength(1);
    const { file, line } = bad.expected.blocking[0];
    expect(bad.diff).toContain(`+++ b/${file}\n`);
    expect(bad.diff.split(/^@@.*$\n/m)[1].split('\n')[line - 1]).toMatch(/^\+./);
    expect(good.expected.blocking).toEqual([]);
  });
});
