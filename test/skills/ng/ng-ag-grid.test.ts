import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-ag-grid');
const references = readdirSync(path.join(dir, 'references')).sort();
const skill = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
const all = [
  skill,
  ...references.map((name) => readFileSync(path.join(dir, 'references', name), 'utf8')),
].join('\n');

// Module names exported by AG Grid 37 (`ag-grid-community`, `ag-grid-enterprise`, `ag-charts-enterprise`).
// A new name in the skill is checked against the package before it is added here.
const currentModules = new Set([
  'AgChartsEnterpriseModule',
  'AllCommunityModule',
  'AllEnterpriseModule',
  'CellSelectionModule',
  'ClientSideRowModelModule',
  'ExcelExportModule',
  'RowGroupingModule',
  'ServerSideRowModelModule',
  'SetFilterModule',
  'ValidationModule',
]);

describe('ng-ag-grid', () => {
  it('has the setup and the gotchas reference only', () => {
    expect(references).toEqual(['gotchas.md', 'setup.md']);
  });

  it('routes to exactly the reference files that exist', () => {
    const routed = [...skill.matchAll(/`references\/([\w-]+\.md)`/g)].map(
      (match) => match[1] ?? '',
    );
    expect([...new Set(routed)].sort()).toEqual(references);
  });

  it('names only modules of the current major', () => {
    const named = [...all.matchAll(/\b[A-Z]\w*Module\b/g)].map((match) => match[0]);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !currentModules.has(name))).toEqual([]);
  });
});
