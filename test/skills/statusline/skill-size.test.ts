import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const skill = fs.readFileSync(
  path.join(root, 'skills/statusline/context-statusline/SKILL.md'),
  'utf-8',
);
const doc = fs.readFileSync(path.join(root, 'site/usage/statusline.md'), 'utf-8');

describe('context-statusline SKILL.md (#773)', () => {
  it('stays within 45 lines and has the sections Install and Rules', () => {
    const lines = skill.trimEnd().split('\n');
    expect(lines.length).toBeLessThanOrEqual(45);
    for (const heading of ['## Install', '## Rules']) expect(lines).toContain(heading);
  });

  it('the details live in site/usage/statusline.md', () => {
    expect(doc).toContain('### Installer details');
    expect(doc).toContain('settings.json.bak-<timestamp>');
  });
});
