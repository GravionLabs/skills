import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { groupSkills } from '../../helpers/marketplace';

// Structure only (docs/agents-md-refs/tests.md): sections and links, no wording.
const root = path.resolve(__dirname, '../../../skills');
const dir = path.join(root, 'delivery/grill-me');
const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
const headings = text.split('\n').filter((l) => /^#{1,3} /.test(l));

describe('grill-me SKILL.md', () => {
  it('has the frontmatter name and a description', () => {
    const fm = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
    expect(/^name: grill-me$/m.test(fm)).toBe(true);
    expect(/^description: .+/m.test(fm)).toBe(true);
  });

  it('keeps the sections of the interview, the clients, deferral and the result', () => {
    expect(headings).toEqual([
      '## Input',
      '## Loop',
      '## Option `--docs`',
      '## Clients',
      '## Deferred decisions',
      '## Result',
    ]);
  });

  it('links the attribution to its source repository', () => {
    const links = [...text.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((m) => m[1]);
    expect(links.includes('https://github.com/mattpocock/skills')).toBe(true);
  });

  it('drops the ledger, publish and runner gate artefacts', () => {
    expect(fs.readdirSync(dir).sort()).toEqual(['SKILL.md']);
  });

  it('is listed in the delivery group of marketplace.json', () => {
    expect(groupSkills('delivery').includes('grill-me')).toBe(true);
  });
});
