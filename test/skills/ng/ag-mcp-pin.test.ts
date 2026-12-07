import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// #1559: the AG Grid MCP server runs with a pinned version, never the latest npm serves.
const root = path.resolve(__dirname, '../../../skills/ng');
const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.(md|json|ts|mjs|ps1)$/.test(name))
  .map((name) => ({ file: name, text: readFileSync(path.join(root, name), 'utf8') }));

const unpinnedCommand = /npx(?:\s+-y)?\s+ag-mcp(?![@\w-])/g;
const unpinnedArgs = /"args":\s*\[[^\]]*"ag-mcp"/g;
const pinned = /ag-mcp@(\d+\.\d+\.\d+)/g;

describe('ag-mcp version pin', () => {
  it('starts ag-mcp nowhere under skills/ng without a version', () => {
    for (const { file, text } of files) {
      expect(text.match(unpinnedCommand) ?? [], file).toEqual([]);
      expect(text.match(unpinnedArgs) ?? [], file).toEqual([]);
    }
  });

  it('names the same version in ng-ag-grid and the MCP reference of ng-implementation', () => {
    const versions = (file: string): string[] => {
      const text = files.find((entry) => entry.file === file)?.text ?? '';
      return [...text.matchAll(pinned)].map((match) => match[1] ?? '');
    };
    const setup = versions(path.join('ng-ag-grid', 'references', 'setup.md'));
    const mcp = versions(path.join('ng-implementation', 'references', 'mcp.md'));
    expect(setup.length).toBeGreaterThan(0);
    expect(mcp.length).toBeGreaterThan(0);
    expect(new Set([...setup, ...mcp]).size).toBe(1);
  });
});
