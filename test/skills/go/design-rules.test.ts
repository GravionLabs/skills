// The design rules of go-implementation and their two eval cases (#2012).
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const skill = 'skills/go/go-implementation';
const schema = JSON.parse(read('skills/shared/code-review/schema/review.schema.json'));
const validate = new Ajv2020({ strict: false }).compile(schema);
const fixture = (name: string) => JSON.parse(read(`evals/code-review/go-design-${name}.json`));

// The lines a one-hunk diff adds, by their line number in the new file.
const added = (diff: string) => {
  const hunk = diff.split(/^@@.*$\n/m)[1] ?? '';
  const after = hunk.split('\n').filter((l) => !l.startsWith('-'));
  return new Map(after.flatMap((l, i) => (l.startsWith('+') ? [[i + 1, l.slice(1)]] : [])));
};

describe('go design rules', () => {
  it('design.md has its sections within 60 lines and SKILL.md links it', () => {
    const rules = read(`${skill}/references/design.md`);
    expect(rules.trimEnd().split('\n').length).toBeLessThanOrEqual(60);
    expect(rules.match(/^## .+$/gm)).toEqual(['## Rules', '## Checks']);
    const section =
      read(`${skill}/SKILL.md`)
        .split(/^## Design$/m)[1]
        ?.split(/^## /m)[0] ?? '';
    expect(section.trim().split('\n')).toHaveLength(1);
    expect(section.match(/references\/design\.md/g)).toHaveLength(2);
    expect(existsSync(path.join(root, 'skills/shared/implementation/references/design.md'))).toBe(
      true,
    );
  });

  it.each([
    [skill, ['## The package with the rule', '## The package that owns the access'], 2],
    [
      'skills/go/go-test',
      [
        '## The decision: a table test',
        '## The flow: a hand-written fake',
        '## The access: the real database',
      ],
      3,
    ],
  ])('%s shows the database example and links it from SKILL.md', (dir, headings, blocks) => {
    const example = read(`${dir}/references/database.md`);
    expect(example.match(/^## .+$/gm)).toEqual(headings);
    expect(example.match(/^```go$/gm)).toHaveLength(blocks);
    expect(read(`${dir}/SKILL.md`).match(/`references\/database\.md`/g)).toHaveLength(1);
  });

  it('the breaking eval case has one blocking finding on the import its diff adds', () => {
    const fx = fixture('border');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toHaveLength(1);
    const [finding] = fx.expected.blocking;
    expect(fx.diff).toContain(`+++ b/${finding.file}\n`);
    expect(added(fx.diff).get(finding.line)).toContain('/internal/db"');
  });

  it('the keeping eval case adds no such import and has no blocking finding', () => {
    const fx = fixture('border-kept');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
    expect([...added(fx.diff).values()].join('\n')).not.toContain('internal/db');
    expect(fx.repository).toEqual(fixture('border').repository);
  });
});
