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

  it('has the server block once, in ng-ag-grid, with one version', () => {
    const blocks = files.flatMap(({ file, text }) =>
      [...text.matchAll(/"ag-mcp":\s*\{/g)].map(() => file),
    );
    expect(blocks).toEqual([path.join('ng-ag-grid', 'references', 'setup.md')]);

    const pins = files.flatMap(({ file, text }) =>
      [...text.matchAll(pinned)].map((match) => ({ file, version: match[1] ?? '' })),
    );
    expect([...new Set(pins.map((pin) => pin.file))]).toEqual(blocks);
    expect(new Set(pins.map((pin) => pin.version)).size).toBe(1);
  });
});
