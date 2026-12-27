// The design rules of implementation and the two cases in which code-review blocks on design (#2010).
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const exists = (file: string) => existsSync(path.join(root, file));
const review = 'skills/shared/code-review';
const schema = JSON.parse(read(`${review}/schema/review.schema.json`));
const validate = new Ajv2020({ strict: false }).compile(schema);
const section = (text: string, name: string) =>
  text.split(new RegExp(`^## ${name}$`, 'm'))[1]?.split(/^## /m)[0] ?? '';
const links = (text: string) => text.match(/(references\/)?design[\w-]*\.md/g);
const fixture = (name: string) => JSON.parse(read(`evals/code-review/design-${name}.json`));

describe('design rules', () => {
  it('design.md has its sections within 60 lines and SKILL.md links it', () => {
    const rules = read('skills/shared/implementation/references/design.md');
    expect(rules.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    expect(rules.match(/^## .+$/gm)).toEqual(['## What comes first', '## Rules']);
    const skill = read('skills/shared/implementation/SKILL.md');
    expect(links(section(skill, 'Design'))).toEqual(['references/design.md']);
  });

  it('code-review loads the design findings from its Blocking section', () => {
    const blocking = section(read(`${review}/SKILL.md`), 'Blocking');
    expect(links(blocking)).toEqual(['references/design-findings.md']);
    expect(exists(`${review}/references/design-findings.md`)).toBe(true);
  });

  it.each(['smells.md', 'reviewer-contract.md'])('%s points to the design findings', (file) => {
    expect(links(read(`${review}/references/${file}`))).not.toBeNull();
  });

  it.each([
    'docs/specs/code-review.md',
    `${review}/SKILL.md`,
    `${review}/references/reviewer-contract.md`,
  ])('%s names a red review rule as blocking', (file) => {
    expect(read(file)).toMatch(
      /breaks a (🔴 rule of a `## Review rules` section|rule that a `## Review rules` section marks red)/,
    );
  });

  it.each(['stated-limit', 'second-responsibility'])(
    'the eval case %s has one blocking finding on a line of its diff',
    (name) => {
      const fx = fixture(name);
      expect(validate(fx.expected)).toBe(true);
      expect(fx.expected.blocking).toHaveLength(1);
      const changed = fx.diff.match(/^\+\+\+ b\/.+$/gm);
      expect(changed).toEqual([`+++ b/${fx.expected.blocking[0].file}`]);
    },
  );

  it('the clean eval case has no blocking finding', () => {
    const fx = fixture('clean');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
  });
});
