import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (p: string): string => readFileSync(path.join(root, p), 'utf8');
const doc = read('site/usage/project-config.md');

describe('site/usage/project-config.md', () => {
  it('names no JetBrains command as formatter or linter, here or in the skills', () => {
    const refs = 'skills/shared/implementation/references';
    const texts = [
      'site/usage/project-config.md',
      'skills/shared/project-setup/SKILL.md',
      'skills/shared/project-setup/scripts/Set-ProjectSetup.ps1',
      ...readdirSync(path.join(root, refs)).map((f) => `${refs}/${f}`),
    ];
    for (const p of texts)
      expect(read(p), p).not.toMatch(/\bjb\b|resharper|cleanupcode|inspectcode/i);
  });
  it('documents precedence, errors and the gitignore note', () => {
    expect(doc).toMatch(/replaces all default commands/i);
    expect(doc).toMatch(/not installed is an error/i);
    expect(doc).toMatch(/^\.agents\/\*$/m);
    expect(doc).toMatch(/^!\.agents\/config\.json$/m);
  });
  it('is linked from README and the site sidebar', () => {
    expect(read('README.md')).toContain('site/usage/project-config.md');
    expect(read('site/src/lib/sidebar.mts')).toContain('/usage/project-config');
  });
  it('is mentioned by the implementation skill and stays within 100 lines', () => {
    const s = read('skills/shared/implementation/SKILL.md');
    expect(s).toContain('.agents/config.json');
    expect(s.split('\n').length).toBeLessThanOrEqual(100);
  });
  it('implementation Before commit has separate targeted and full-run items', () => {
    const s = read('skills/shared/implementation/SKILL.md');
    expect(s).toMatch(/^- \[ \] Build passes .*never the full suite\)$/m);
    expect(s).toMatch(/^- \[ \] Full suite and `gate` .*not run in a session/m);
  });
  it('skills link the override doc by full URL, not a relative site/ path', () => {
    const f = read('skills/shared/implementation/references/format.md');
    expect(f).toContain(
      'https://github.com/GravionLabs/skills/blob/main/site/usage/project-config.md',
    );
    expect(f).not.toMatch(/(^|[^/])(docs|site)\/usage\//m);
  });
});
