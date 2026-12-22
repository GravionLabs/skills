import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// #1461: the lead skill and the Orca and Claude Code adapters are removed (ADR 0023). #1930: so are the MCP server
// generators. No file names them any more, except the ADRs and the changelog. The names are built so this file names none.
const root = path.resolve(__dirname, '../..');
const REMOVED = [
  ['deliver', 'lead'],
  ['host', 'orca'],
  ['host', 'claude-code'],
  ['ts', 'mcp-server-generator'],
  ['dotnet', 'mcp-server-generator'],
].map((parts) => parts.join('-'));

describe('removed skills', () => {
  it.each(REMOVED)('no tracked file outside docs/adr/ and CHANGELOG.md names %s', (name) => {
    let out = '';
    try {
      out = execFileSync(
        'git',
        ['grep', '-l', '-F', name, '--', '.', ':!docs/adr/', ':!CHANGELOG.md'],
        { cwd: root, encoding: 'utf8' },
      );
    } catch (error) {
      // git grep exits 1 when nothing matches
      if ((error as { status?: number }).status !== 1) throw error;
    }
    expect(out.trim().split('\n').filter(Boolean)).toEqual([]);
  });
});
