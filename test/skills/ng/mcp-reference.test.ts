import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-implementation/references');
const mcp = readFileSync(path.join(dir, 'mcp.md'), 'utf8');

describe('ng-implementation MCP reference', () => {
  it('has the setup and client table, no tool table and no experimental section', () => {
    const headings = mcp.match(/^## .*$/gm) ?? [];
    expect(headings).toEqual(expect.arrayContaining(['## Setup', '## Client config files']));
    expect(headings.filter((h) => /tools/i.test(h))).toEqual([]);
  });
  it('documents --root', () => {
    expect(mcp).toContain('`--root <dir>`');
  });
  it('notes that ng new --ai-config writes the server config', () => {
    expect(mcp).toContain('`ng new --ai-config <client>`');
  });
});

describe('ng-implementation removed references', () => {
  it.each(['component.md', 'signal-store.md'])('has no %s', (file) => {
    expect(existsSync(path.join(dir, file))).toBe(false);
  });
});
