import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skillDir = path.resolve(__dirname, '../../../skills/github/github-issue');
const read = (rel: string): string => readFileSync(path.join(skillDir, rel), 'utf8');

describe('github-issue level-prefixed titles', () => {
  const skill = read('SKILL.md');
  const section = skill.slice(skill.indexOf('## Issue Types'), skill.indexOf('## Routing'));

  it('lists every level prefix in the Issue Types table', () => {
    for (const prefix of ['[Epic] ', '[Feature] ', '[PBI] ', '[Bug] ']) {
      expect(section).toContain(prefix);
    }
  });

  it('has no Task row (#890)', () => {
    const table = section.split('\n').filter((l) => l.startsWith('|'));
    expect(table.some((l) => l.includes('`task`'))).toBe(false);
    expect(table.some((l) => /Tasks/.test(l))).toBe(false);
  });
});
