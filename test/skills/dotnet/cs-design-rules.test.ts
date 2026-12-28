// The design rules of cs-implementation and their eval cases (#2013).
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const skillDir = 'skills/dotnet/cs-implementation';
const skill = read(`${skillDir}/SKILL.md`);
const section = (name: string) =>
  skill.split(new RegExp(`^## ${name}$`, 'm'))[1]?.split(/^## /m)[0] ?? '';
const schema = JSON.parse(read('skills/shared/code-review/schema/review.schema.json'));
const validate = new Ajv2020({ strict: false }).compile(schema);
const fixture = (name: string) =>
  JSON.parse(read(`evals/code-review/cs-design-layer-${name}.json`));

describe('cs-implementation design rules', () => {
  it('design.md has its sections within 60 lines', () => {
    const rules = read(`${skillDir}/references/design.md`);
    expect(rules.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    expect(rules.match(/^## .+$/gm)).toEqual([
      '## Border and layers',
      '## How code is cut',
      '## Abstractions and configuration',
      '## Database',
      '## A check that holds it',
    ]);
  });

  it('SKILL.md says in one line when to read it, next to the shared rules', () => {
    const lines = section('Design').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.match(/`(implementation` `)?references\/design\.md/g)).toEqual([
      '`references/design.md',
      '`implementation` `references/design.md',
    ]);
  });

  it('the Review rules carry the severity of the four design findings', () => {
    const marked = section('Review rules')
      .split('\n')
      .filter((line) => /🔴|🟡/u.test(line));
    expect(marked.map((line) => line.match(/🔴|🟡/gu))).toEqual([
      ['🔴', '🟡'],
      ['🔴', '🟡'],
      ['🟡'],
      ['🟡'],
    ]);
  });

  it('the broken eval case blocks one line of its diff', () => {
    const fx = fixture('broken');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toHaveLength(1);
    expect(fx.diff.match(/^\+\+\+ b\/.+$/gm)).toEqual([`+++ b/${fx.expected.blocking[0].file}`]);
  });

  it('the kept eval case has no blocking finding', () => {
    const fx = fixture('kept');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
  });
});
