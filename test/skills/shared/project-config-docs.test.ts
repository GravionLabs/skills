import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const read = (p: string): string => readFileSync(path.join(root, p), 'utf8');
const doc = read('site/usage/project-config.md');

describe('site/usage/project-config.md', () => {
  it('names no JetBrains command as formatter or linter', () => {
    expect(doc).not.toMatch(/\bjb\b|resharper|cleanupcode|inspectcode/i);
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
});
