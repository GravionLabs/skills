import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(
  path.resolve(__dirname, '../../../skills/go/go-implementation/SKILL.md'),
  'utf8',
);
const section = /^## Format$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(skill)?.[1] ?? '';
const lines = section.split('\n').filter((l) => l.trim());
describe('go-implementation ## Format', () => {
  it('is one line that calls the script with -Language go only and points to format.md', () => {
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Format-Changed.ps1 -Language go`');
    expect(lines[0]).toContain('references/format.md');
  });
});

describe('go skills structure', () => {
  it('go-implementation has Review rules and stays within 100 lines', () => {
    expect(skill).toMatch(/^## Review rules$/m);
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
