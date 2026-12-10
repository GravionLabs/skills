import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// #1592: AGENTS.md no longer states these rules, so each failure message names the limit and the fix
const script = path.resolve(__dirname, '../../scripts/check-marketplace.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-marketplace-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const write = (rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), content);
};

describe('check-marketplace.mjs failure output', () => {
  it('names the limit and the fix of every rule', () => {
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    fs.copyFileSync(script, path.join(dir, 'scripts/check-marketplace.mjs'));
    write('skills/a/dup/SKILL.md', '---\nname: dup\n---\n');
    write('skills/b/dup/SKILL.md', '---\nname: other\n---\n');
    write('skills/c/new/SKILL.md', '---\nname: new\n---\n');
    const plugin = (name: string) => ({ name, description: 'd', source: './', skills: [] });
    write(
      '.claude-plugin/marketplace.json',
      JSON.stringify({ plugins: [plugin('a'), plugin('b')] }),
    );
    const r = spawnSync(process.execPath, [path.join(dir, 'scripts/check-marketplace.mjs')], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    const fix = '`node scripts/check-marketplace.mjs --fix`';
    for (const message of [
      'skill names are unique across groups, rename one',
      'it must equal the folder name: set "name: dup"',
      `source "./", then run ${fix}`,
      `skills differ from skills/a/; the list is generated, run ${fix}`,
      `groups.json of skills-manage is out of date; it is generated, run ${fix}`,
    ])
      expect(r.stderr).toContain(message);
  });
});
