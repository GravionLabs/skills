import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-implementation/references');
const read = (file: string): string => readFileSync(path.join(dir, file), 'utf8');

const TOOLS_22_3 = [
  'search_documentation',
  'get_best_practices',
  'list_projects',
  'run_target',
  'devserver_start',
  'devserver_stop',
  'devserver_wait_for_build',
  'onpush_zoneless_migration',
  'ai_tutor',
];
const REMOVED_TOOLS = ['find_examples', 'modernize'];

describe('ng-implementation component scaffold', () => {
  it('sets no changeDetection, OnPush is the default', () => {
    expect(read('component.md')).not.toContain('ChangeDetectionStrategy.OnPush');
  });
});

describe('ng-implementation MCP reference', () => {
  const mcp = read('mcp.md');
  const defaultTools = mcp.split('\n## Default tools')[1]?.split('\n## ')[0] ?? '';

  it('names the nine default tools of Angular CLI 22.3', () => {
    for (const tool of TOOLS_22_3) {
      expect(defaultTools).toContain(`\`${tool}\``);
    }
    expect(defaultTools.match(/^\| `/gm)).toHaveLength(TOOLS_22_3.length);
  });
  it('drops the tools that 22.3 no longer names', () => {
    for (const tool of REMOVED_TOOLS) {
      expect(mcp).not.toContain(tool);
    }
  });
  it('says the experimental list is empty and documents --root', () => {
    const experimental = mcp.split('\n## Experimental tools')[1]?.split('\n## ')[0] ?? '';
    expect(experimental).toContain('empty in 22.3');
    expect(mcp).toContain('`--root <dir>`');
  });
  it('notes that ng new --ai-config writes the server config', () => {
    expect(mcp).toContain('`ng new --ai-config <client>`');
  });
});
