import * as fs from 'fs';
import * as path from 'path';

import { groupSkills } from '../../helpers/marketplace';

const root = path.resolve(__dirname, '../../..');
const pkg = path.join(root, 'skills', 'rs');
const skills = ['rs-build-cache', 'rs-implementation', 'rs-test'];
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('rs group', () => {
  it('rs-test description explains purpose, not just keywords', () => {
    const text = read('skills/rs/rs-test/SKILL.md');
    expect(/^description: (.*)$/m.exec(text)![1].length).toBeGreaterThan(60);
  });

  it('README knows rs', () => {
    expect(read('README.md')).toMatch(/^\| `rs`\s+\| `rs-implementation`, `rs-test`/m);
  });

  it.each(skills)('%s has valid frontmatter and size', (name) => {
    const text = fs.readFileSync(path.join(pkg, '.', name, 'SKILL.md'), 'utf8');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
    expect(fm).not.toBeNull();
    expect(fm![1]).toMatch(new RegExp(`^name: ${name}$`, 'm'));
    expect(fm![1]).toMatch(/^description:/m);
    expect(text.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('rs-implementation has Review rules', () => {
    const text = fs.readFileSync(path.join(pkg, 'rs-implementation', 'SKILL.md'), 'utf8');
    expect(text).toMatch(/^## Review rules$/m);
  });

  it('manifest lists exactly the skills on disk and every referenced file exists', () => {
    expect(groupSkills('rs').sort()).toEqual([...skills].sort());
    let refCount = 0;
    for (const name of skills) {
      const text = read(`skills/rs/${name}/SKILL.md`);
      // `<skill>` `references/x.md` points into that shared skill, a bare path into this one
      for (const m of text.matchAll(/(?:`([\w-]+)` )?`(references\/[\w.-]+)`/g)) {
        refCount++;
        const dir = m[1] ? path.join(pkg, '../shared', m[1]) : path.join(pkg, name);
        expect(fs.existsSync(path.join(dir, m[2]))).toBe(true);
      }
    }
    expect(refCount).toBeGreaterThan(0);
  });

  it('is a group of marketplace.json and of the installer groups', () => {
    const groups = JSON.parse(read('skills/delivery/skills-manage/scripts/groups.json'));
    expect(groups.rs).toEqual([...skills].sort());
  });

  describe('lint set', () => {
    const dir = 'skills/rs/rs-implementation';
    // Minimal TOML reader: [tables] and key = value lines (values kept as text).
    const parse = (text: string) => {
      const out: Record<string, Record<string, string>> = {};
      let table = '';
      for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const t = /^\[([\w.-]+)\]$/.exec(line);
        if (t) {
          table = t[1];
          out[table] ??= {};
          continue;
        }
        const kv = /^([\w-]+)\s*=\s*(.+)$/.exec(line);
        expect(kv, `invalid TOML line: ${line}`).not.toBeNull();
        expect(table).not.toBe('');
        out[table][kv![1]] = kv![2];
      }
      return out;
    };

    it('workspace-lints.toml has pedantic and the five restriction lints', () => {
      const t = parse(read(`${dir}/templates/workspace-lints.toml`));
      const clippy = t['workspace.lints.clippy'];
      expect(Object.keys(clippy).sort()).toEqual(
        [
          'allow_attributes',
          'allow_attributes_without_reason',
          'expect_used',
          'panic',
          'pedantic',
          'unwrap_used',
        ].sort(),
      );
      expect(clippy.pedantic).toMatch(/level = "warn".*priority = -1/);
      for (const k of ['unwrap_used', 'expect_used', 'panic', 'allow_attributes'])
        expect(clippy[k]).toBe('"warn"');
      expect(t['workspace.lints.rust'].unsafe_code).toBe('"forbid"');
    });

    it('clippy.toml allows unwrap, expect and panic in tests', () => {
      const text = read(`${dir}/templates/clippy.toml`);
      const keys = parse(`[t]\n${text}`).t;
      for (const k of ['unwrap', 'expect', 'panic', 'indexing-slicing'])
        expect(keys[`allow-${k}-in-tests`]).toBe('true');
      expect(text).toContain('# disallowed-methods');
      expect(text).toContain('# disallowed-types');
    });

    it('lints.md is linked from SKILL.md', () => {
      expect(read(`${dir}/SKILL.md`)).toContain('`references/lints.md`');
    });
  });

  describe('cargo-deny template', () => {
    const dir = 'skills/rs/rs-implementation';

    it('deny.toml has the four sections and the required keys', () => {
      const text = read(`${dir}/templates/deny.toml`);
      for (const t of ['graph', 'advisories', 'licenses', 'bans', 'sources'])
        expect(text).toMatch(new RegExp(`^\\[${t}\\]$`, 'm'));
      expect(text).toMatch(/^all-features = true$/m);
      expect(text).toMatch(/^version = 2$/m);
      expect(text).toMatch(/^wildcards = "deny"$/m);
      expect(text).toMatch(/^allow-wildcard-paths = true$/m);
      expect(text).toMatch(/^unknown-registry = "deny"$/m);
      expect(text).toMatch(/^unknown-git = "deny"$/m);
    });

    it('every ignore example has a reason and an expiry', () => {
      let count = 0;
      for (const m of read(`${dir}/templates/deny.toml`).matchAll(/\{ id = "RUSTSEC[^}]*\}/g)) {
        count++;
        expect(m[0], m[0]).toMatch(/reason = "[^"]+"/);
        expect(m[0], m[0]).toMatch(/expiry = "[^"]+"/);
      }
      expect(count).toBeGreaterThanOrEqual(2);
    });

    it('is linked from SKILL.md', () => {
      expect(read(`${dir}/SKILL.md`)).toContain('`references/deny.md`');
      expect(read(`${dir}/SKILL.md`)).toContain('`templates/deny.toml`');
    });
  });

  describe('Tauri conventions', () => {
    const impl = () => read('skills/rs/rs-implementation/SKILL.md');
    const ref = () => read('skills/rs/rs-implementation/references/tauri.md');

    it('rs-implementation names the reference once', () => {
      expect(impl().match(/`references\/tauri\.md`/g)).toHaveLength(1);
    });

    it('tauri.md has a section per required topic', () => {
      for (const h of [
        /^## Commands$/m,
        /^## Capabilities and permissions/m,
        /^## Layout and separation$/m,
      ])
        expect(ref()).toMatch(h);
    });
  });
});
