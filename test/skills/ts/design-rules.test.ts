// The design rules of ts-implementation and ng-implementation: modules, features and components (#2014).
import { existsSync, readFileSync } from 'node:fs';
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

describe.each(['ts/ts-implementation', 'ng/ng-implementation'])('%s design rules', (skill) => {
  it('references/design.md stays within 60 lines and ## Design links it', () => {
    const file = `skills/${skill}/references/design.md`;
    expect(existsSync(path.join(root, file))).toBe(true);
    expect(read(file).trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    const design = section(read(`skills/${skill}/SKILL.md`), 'Design');
    expect(design.match(/references\/design\.md/g)).not.toBeNull();
  });

  it('## Review rules has a blocking and a note severity for design', () => {
    const rules = section(read(`skills/${skill}/SKILL.md`), 'Review rules').split('\n');
    const severity = (word: RegExp) => rules.find((line) => word.test(line))?.match(/🔴|🟡/)?.[0];
    expect(severity(/import cycle/)).toBe('🔴');
    expect(severity(/barrel/)).toBe('🟡');
  });
});

describe('design eval cases', () => {
  it.each(['ts-import-cycle', 'ng-http-in-component'])(
    '%s has one blocking finding on a file of its diff',
    (name) => {
      const fx = fixture(name);
      expect(validate(fx.expected)).toBe(true);
      expect(fx.expected.blocking).toHaveLength(1);
      const changed: string[] = fx.diff.match(/^\+\+\+ b\/.+$/gm);
      expect(changed.includes(`+++ b/${fx.expected.blocking[0].file}`)).toBe(true);
    },
  );

  it.each(['ts-no-cycle', 'ng-http-in-service'])('%s has no blocking finding', (name) => {
    const fx = fixture(name);
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
  });
});
