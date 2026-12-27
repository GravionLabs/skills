// The Rust design rules: crates, modules and Tauri commands (#2015).
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const skill = 'skills/rs/rs-implementation';
const schema = JSON.parse(read('skills/shared/code-review/schema/review.schema.json'));
const validate = new Ajv2020({ strict: false }).compile(schema);
const fixture = (name: string) =>
  JSON.parse(read(`evals/code-review/rs-tauri-border-${name}.json`));

describe('rs design rules', () => {
  it('design.md has its sections within 60 lines', () => {
    const rules = read(`${skill}/references/design.md`);
    expect(rules.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    expect(rules.match(/^## .+$/gm)).toEqual([
      '## Crates and modules',
      '## Types and traits',
      '## Tauri commands',
      '## Checks',
    ]);
  });

  it('SKILL.md says in one line when to read it and names the shared rules', () => {
    const lines = read(`${skill}/SKILL.md`)
      .split('\n')
      .filter((l) => l.includes('references/design.md'));
    expect(lines).toHaveLength(1);
    expect(lines[0].match(/(`implementation` )?`references\/design\.md`/g)).toEqual([
      '`references/design.md`',
      '`implementation` `references/design.md`',
    ]);
  });

  it('both Tauri border rules are 🟡, and 🔴 for a stated border', () => {
    const rules = read(`${skill}/SKILL.md`)
      .split(/^## Review rules$/m)[1]
      .split('\n')
      .filter((l) => /^- .*tauri/.test(l));
    expect(rules.map((l) => l.match(/🔴|🟡|🟢/gu))).toEqual([
      ['🟡', '🔴'],
      ['🟡', '🔴'],
    ]);
  });

  it('the eval case that breaks the border has one blocking finding on an added line', () => {
    const fx = fixture('broken');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toHaveLength(1);
    const [finding] = fx.expected.blocking;
    expect(fx.diff.match(/^\+\+\+ b\/.+$/gm)).toEqual([`+++ b/${finding.file}`]);
    // the hunk starts at line 1: count the lines of the new file
    const after = fx.diff
      .split(/^@@.*$\n/m)[1]
      .split('\n')
      .filter((l: string) => !l.startsWith('-'));
    expect(after[finding.line - 1]).toMatch(/^\+/);
  });

  it('the eval case that keeps the border has no blocking finding', () => {
    const fx = fixture('kept');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
    expect(fx.repository).toEqual(fixture('broken').repository);
  });
});
