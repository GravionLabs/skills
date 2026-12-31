import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

// #1967: the skills of a language use its file extension as prefix. The old names stay only in the rename table of
// CONTRIBUTING.md; the test skill of .NET is also an option id of project-setup (the command) and a plugin of dotnet/skills.
const RENAMED = ['rust', 'dotnet', 'kotlin'].flatMap((lang) =>
  ['implementation', 'test'].map((kind) => `${lang}-${kind}`),
);
const OPTION_ID = [
  'skills/shared/project-setup/scripts/Set-ProjectSetup.ps1',
  'site/frameworks.md',
];

// #1969: the migration guide names the old skills, and so do the tests of the messages about them
const GUIDE = 'site/guides/migrate-v7.md';
const MESSAGE_TESTS: Record<string, string> = {
  ['rust-' + 'test']: 'test/skills/delivery/',
};

// #1969: each script holds its own copy of the table old id to new id (the skills are installed one by one)
const TABLES = [
  'skills/shared/implementation/scripts/Format-Changed.ps1',
  'skills/shared/implementation/scripts/Invoke-Tests.ps1',
  'skills/shared/lessons/scripts/Get-Lessons.ps1',
  'skills/delivery/skills-manage/scripts/Install-Skills.ps1',
  'skills/delivery/deliver/scripts/skill-path.mts',
];

/** The tracked files outside docs/adr/ and CHANGELOG.md that name `name` as a whole word. */
function filesNaming(name: string): string[] {
  try {
    return execFileSync(
      'git',
      ['grep', '-l', '-w', '-F', name, '--', '.', ':!docs/adr/', ':!CHANGELOG.md'],
      { cwd: root, encoding: 'utf8' },
    )
      .trim()
      .split('\n');
  } catch (error) {
    // git grep exits 1 when nothing matches
    if ((error as { status?: number }).status !== 1) throw error;
    return [];
  }
}

describe('renamed language skills', () => {
  it.each(RENAMED)('%s is named only in the rename table and as an option id', (name) => {
    const allowed = ['CONTRIBUTING.md', GUIDE, ...(name === 'dotnet-' + 'test' ? OPTION_ID : [])];
    const tests = MESSAGE_TESTS[name];
    expect(
      filesNaming(name).filter(
        (file) => !allowed.includes(file) && !(tests && file.startsWith(tests)),
      ),
    ).toEqual([]);
  });

  it.each(TABLES)('%s holds the same rename table', (file) => {
    const line = readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .find((text) => /^(\$renamed|const RENAMED) =/.test(text));
    const pairs = [...(line ?? '').matchAll(/(\w+)\s*[=:]\s*'(\w+)'/g)].map((m) => [m[1], m[2]]);
    expect(
      Object.fromEntries(pairs),
      `${file}: copy the table of the other scripts in TABLES of this test`,
    ).toEqual({ rust: 'rs', dotnet: 'cs', kotlin: 'kt' });
  });

  it('CONTRIBUTING.md names an old skill only in a row of the rename table', () => {
    const lines = readFileSync(path.join(root, 'CONTRIBUTING.md'), 'utf8').split('\n');
    for (const name of RENAMED) {
      const hits = lines.filter((line) => new RegExp(`\\b${name}\\b`).test(line));
      expect(hits.some((line) => line.startsWith(`| \`${name}\` `))).toBe(true);
      expect(hits.filter((line) => !line.startsWith('| '))).toEqual([]);
    }
  });
});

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
