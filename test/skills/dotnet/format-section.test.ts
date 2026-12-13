import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(
  path.resolve(__dirname, '../../../skills/dotnet/dotnet-implementation/SKILL.md'),
  'utf8',
);
const section = /^## Format$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(skill)?.[1] ?? '';
const lines = section.split('\n').filter((l) => l.trim());
describe('dotnet-implementation ## Format', () => {
  it('is one line that calls the script with -Language dotnet only and points to format.md', () => {
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Format-Changed.ps1 -Language dotnet`');
    expect(lines[0]).not.toContain('-Extensions');
    expect(lines[0]).not.toContain('-Command');
    expect(lines[0]).toContain('references/format.md');
  });
  it('stays within 100 lines of skill', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
