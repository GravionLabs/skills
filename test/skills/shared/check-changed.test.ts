import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(root, 'skills/shared/implementation/templates/check-changed.mts');
const posix = process.platform !== 'win32';

// Fake tools in node_modules/.bin print their arguments and fail when a marker file exists.
const fake = (name: string) =>
  `#!/usr/bin/env node
const fs = require('fs');
console.log('${name} ' + process.argv.slice(2).join(' '));
if (fs.existsSync('fail-${name}')) { console.error('${name} says no'); process.exit(1); }
`;

describe.skipIf(!posix)('check-changed.mts', () => {
  let tmp: string;
  const sh = (cmd: string, ...args: string[]) =>
    spawnSync(cmd, args, { cwd: tmp, encoding: 'utf8' });
  const runRaw = (...args: string[]) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: tmp,
      encoding: 'utf8',
      env: { ...process.env, DELIVER_BASE: '' },
    });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  const run = (...args: string[]) => runRaw('--no-cache', ...args);

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-changed-'));
    const bin = path.join(tmp, 'node_modules/.bin');
    fs.mkdirSync(bin, { recursive: true });
    for (const t of ['oxfmt', 'oxlint', 'vitest']) {
      fs.writeFileSync(path.join(bin, t), fake(t), { mode: 0o755 });
    }
    fs.mkdirSync(path.join(tmp, '.agents'));
    fs.writeFileSync(
      path.join(tmp, '.agents/config.json'),
      JSON.stringify({ checks: [{ name: 'extra', command: 'echo extra-check-output' }] }),
    );
    fs.writeFileSync(path.join(tmp, 'a.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(tmp, '.gitignore'), 'node_modules\nfail-*\n');
    sh('git', 'init', '-q', '-b', 'main');
    sh('git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.');
    sh('git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
    sh('git', 'checkout', '-q', '-b', 'work');
    fs.writeFileSync(path.join(tmp, 'b.ts'), 'export const b = 2;\n'); // untracked
    fs.appendFileSync(path.join(tmp, 'a.ts'), 'export const c = 3;\n'); // modified
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  afterEach(() => {
    for (const t of ['oxfmt', 'oxlint', 'vitest'])
      fs.rmSync(path.join(tmp, `fail-${t}`), { force: true });
  });

  it('green run prints one line and exits 0', () => {
    const r = run();
    expect(r.status).toBe(0);
    expect(r.out.trim().split('\n')).toEqual(['check:changed: ok (2 changed files)']);
  });

  it('a failing step prints only its own output and exits non-zero', () => {
    fs.writeFileSync(path.join(tmp, 'fail-oxlint'), '');
    const r = run('--base=main');
    expect(r.status).toBe(1);
    expect(r.out).toContain('=== check:changed lint: FAILED');
    expect(r.out).toContain('oxlint says no');
    expect(r.out).not.toContain('oxfmt');
    expect(r.out).not.toContain('vitest');
    expect(r.out).not.toContain('extra-check-output');
  });

  it('a failing config check prints its output', () => {
    const cfg = path.join(tmp, '.agents/config.json');
    const orig = fs.readFileSync(cfg, 'utf8');
    fs.writeFileSync(
      cfg,
      JSON.stringify({ checks: [{ name: 'bad', command: 'echo nope; exit 3' }] }),
    );
    const r = run();
    fs.writeFileSync(cfg, orig);
    expect(r.status).toBe(1);
    expect(r.out).toContain('check bad: FAILED (exit 3)');
    expect(r.out).toContain('nope');
  });

  it('selects tests with vitest related from the changed files and passes the worker limit', () => {
    fs.writeFileSync(path.join(tmp, 'fail-vitest'), '');
    const r = spawnSync(process.execPath, [SCRIPT, '--no-cache'], {
      cwd: tmp,
      encoding: 'utf8',
      env: { ...process.env, DELIVER_BASE: '', GATE_MAX_WORKERS: '3' },
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('vitest related --run --maxWorkers=3 a.ts b.ts');
  });

  it('exits 2 for an unknown base', () => {
    const r = run('--base=nope');
    expect(r.status).toBe(2);
    expect(r.err).toContain('merge-base');
  });

  describe('pass cache', () => {
    const cacheDir = () => path.join(tmp, '.git/check-changed');
    const entries = () => (fs.existsSync(cacheDir()) ? fs.readdirSync(cacheDir()).length : 0);
    beforeEach(() => fs.rmSync(cacheDir(), { recursive: true, force: true }));
    afterEach(() => {
      fs.writeFileSync(path.join(tmp, 'b.ts'), 'export const b = 2;\n');
      fs.rmSync(path.join(tmp, '.agents/config.json.bak'), { force: true });
    });

    it('a second run on unchanged content is a cache hit, stored under the git dir', () => {
      expect(runRaw().out).toContain('check:changed: ok');
      expect(entries()).toBe(1);
      const second = runRaw();
      expect(second.status).toBe(0);
      expect(second.out.trim()).toBe('cached pass');
      expect(fs.existsSync(path.join(tmp, 'check-changed'))).toBe(false);
    });

    it('--no-cache ignores the cache and stores nothing', () => {
      expect(runRaw('--no-cache').out).toContain('check:changed: ok');
      expect(entries()).toBe(0);
      runRaw();
      expect(runRaw('--no-cache').out).toContain('check:changed: ok');
    });

    it('a changed file is a cache miss', () => {
      runRaw();
      fs.writeFileSync(path.join(tmp, 'b.ts'), 'export const b = 22;\n');
      expect(runRaw().out).toContain('check:changed: ok');
      expect(entries()).toBe(2);
    });

    it('another --base is a cache miss', () => {
      const id = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
      sh('git', 'branch', '-f', 'other', 'main');
      sh('git', 'checkout', '-q', 'other');
      sh('git', ...id, 'commit', '-q', '--allow-empty', '-m', 'other');
      sh('git', 'checkout', '-q', 'work');
      expect(runRaw('--base=main').out).toContain('check:changed: ok');
      expect(runRaw('--base=other').out).toContain('check:changed: ok');
      expect(entries()).toBe(2);
    });

    it('a changed step list is a cache miss', () => {
      runRaw();
      const cfg = path.join(tmp, '.agents/config.json');
      const orig = fs.readFileSync(cfg, 'utf8');
      fs.writeFileSync(cfg, JSON.stringify({ checks: [{ name: 'more', command: 'echo more' }] }));
      const r = runRaw();
      fs.writeFileSync(cfg, orig);
      expect(r.out).toContain('check:changed: ok');
      expect(entries()).toBe(2);
    });

    it('a failed run is never cached', () => {
      fs.writeFileSync(path.join(tmp, 'fail-oxlint'), '');
      expect(runRaw().status).toBe(1);
      expect(entries()).toBe(0);
      expect(runRaw().status).toBe(1);
    });
  });
});

// #1651: missing tools, the base of the loop, the cache key, the test mapping, the repository copy
describe.skipIf(!posix)('check-changed.mts on fixture repositories', () => {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
  const dirs: string[] = [];
  const repo = (files: Record<string, string>, bins: string[] = []) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-changed-fx-'));
    dirs.push(dir);
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), text);
    }
    for (const t of bins) {
      fs.mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'node_modules/.bin', t), fake(t), { mode: 0o755 });
    }
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
    const sh = (...args: string[]) =>
      spawnSync('git', [...id, ...args], { cwd: dir, encoding: 'utf8' });
    sh('init', '-q', '-b', 'main');
    sh('add', '.');
    sh('commit', '-q', '-m', 'init');
    return { dir, sh };
  };
  const gate = (dir: string, args: string[] = [], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, DELIVER_BASE: '', ...env },
    });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  it('fails and names a tool package.json lists but node_modules lacks', () => {
    const { dir, sh } = repo({
      'package.json': JSON.stringify({ devDependencies: { oxlint: '1' } }),
      'a.ts': 'export const a = 1;\n',
    });
    sh('checkout', '-q', '-b', 'work');
    fs.appendFileSync(path.join(dir, 'a.ts'), 'export const b = 2;\n');
    const r = gate(dir, ['--no-cache', '--base=main']);
    expect(r.status).toBe(1);
    expect(r.out).toContain('check:changed lint: FAILED');
    expect(r.out).toContain('oxlint');
    expect(r.out).toContain('pnpm install');
  });

  it('a repository that names no linter passes without one', () => {
    const { dir, sh } = repo({ 'a.ts': 'export const a = 1;\n' });
    sh('checkout', '-q', '-b', 'work');
    fs.appendFileSync(path.join(dir, 'a.ts'), 'export const b = 2;\n');
    const r = gate(dir, ['--no-cache', '--base=main']);
    expect(r.status).toBe(0);
  });

  it('the base is DELIVER_BASE, then deliver.base, then origin/release/next', () => {
    const { dir, sh } = repo({ 'a.ts': 'export const a = 1;\n' });
    sh('checkout', '-q', '-b', 'release/next');
    fs.writeFileSync(path.join(dir, 'r.txt'), 'r\n');
    sh('add', '.');
    sh('commit', '-q', '-m', 'release');
    sh('update-ref', 'refs/remotes/origin/release/next', 'HEAD');
    sh('checkout', '-q', '-b', 'work');
    fs.writeFileSync(path.join(dir, 'w.txt'), 'w\n');
    sh('add', '.');
    sh('commit', '-q', '-m', 'work');
    const count = (r: { out: string }) => /ok \((\d+) changed/.exec(r.out)?.[1];
    expect(count(gate(dir, ['--no-cache']))).toBe('1'); // origin/release/next
    expect(count(gate(dir, ['--no-cache'], { DELIVER_BASE: 'main' }))).toBe('2');
    fs.mkdirSync(path.join(dir, '.agents'));
    fs.writeFileSync(
      path.join(dir, '.agents/config.json'),
      JSON.stringify({ deliver: { base: 'main' } }),
    );
    expect(count(gate(dir, ['--no-cache']))).toBe('3'); // + untracked config
    expect(
      count(gate(dir, ['--no-cache', '--base=origin/release/next'], { DELIVER_BASE: 'main' })),
    ).toBe('2');
  });

  it('a bare DELIVER_BASE or deliver.base names the remote branch when only that exists', () => {
    const { dir, sh } = repo({ 'a.ts': 'export const a = 1;\n' });
    sh('checkout', '-q', '-b', 'tmp');
    fs.writeFileSync(path.join(dir, 'r.txt'), 'r\n');
    sh('add', '.');
    sh('commit', '-q', '-m', 'release');
    sh('update-ref', 'refs/remotes/origin/release/next', 'HEAD');
    sh('checkout', '-q', 'main');
    sh('branch', '-q', '-D', 'tmp');
    sh('checkout', '-q', '-b', 'work', 'origin/release/next');
    fs.writeFileSync(path.join(dir, 'w.txt'), 'w\n');
    sh('add', '.');
    sh('commit', '-q', '-m', 'work');
    const count = (r: { out: string }) => /ok \((\d+) changed/.exec(r.out)?.[1];
    expect(count(gate(dir, ['--no-cache'], { DELIVER_BASE: 'release/next' }))).toBe('1');
    fs.mkdirSync(path.join(dir, '.agents'));
    fs.writeFileSync(
      path.join(dir, '.agents/config.json'),
      JSON.stringify({ deliver: { base: 'release/next' } }),
    );
    expect(count(gate(dir, ['--no-cache']))).toBe('2'); // w.txt + untracked config
  });

  it('a deleted file and a merge of the base each void a cached pass', () => {
    const { dir, sh } = repo({ 'a.ts': 'export const a = 1;\n', 'd.txt': 'd\n' });
    sh('checkout', '-q', '-b', 'work');
    fs.writeFileSync(path.join(dir, 'w.txt'), 'w\n');
    const entries = () => {
      const d = path.join(dir, '.git/check-changed');
      return fs.existsSync(d) ? fs.readdirSync(d).length : 0;
    };
    gate(dir, ['--base=main']);
    expect(entries()).toBe(1);
    expect(gate(dir, ['--base=main']).out.trim()).toBe('cached pass');
    fs.rmSync(path.join(dir, 'd.txt'));
    expect(gate(dir, ['--base=main']).out).toContain('check:changed: ok');
    expect(entries()).toBe(2);
    sh('checkout', '-q', 'main');
    fs.writeFileSync(path.join(dir, 'm.txt'), 'm\n');
    sh('add', '.');
    sh('commit', '-q', '-m', 'main moves');
    sh('checkout', '-q', 'work');
    sh('merge', '-q', '--no-edit', 'main');
    expect(gate(dir, ['--base=main']).out).toContain('check:changed: ok');
    expect(entries()).toBe(3);
  });

  it('a changed lockfile and a changed lint config each void a cached pass', () => {
    const { dir, sh } = repo(
      { 'a.ts': 'export const a = 1;\n', 'pnpm-lock.yaml': 'a\n', 'eslint.config.js': 'x\n' },
      ['eslint'],
    );
    sh('checkout', '-q', '-b', 'work');
    fs.appendFileSync(path.join(dir, 'a.ts'), 'export const b = 2;\n');
    const entries = () => fs.readdirSync(path.join(dir, '.git/check-changed')).length;
    gate(dir, ['--base=main']);
    fs.appendFileSync(path.join(dir, 'pnpm-lock.yaml'), 'b\n');
    gate(dir, ['--base=main']);
    expect(entries()).toBe(2);
    fs.appendFileSync(path.join(dir, 'eslint.config.js'), 'y\n');
    gate(dir, ['--base=main']);
    expect(entries()).toBe(3);
  });
});

describe('the repository copy of the gate script', () => {
  const block = /\/\/ <repository-settings>[\s\S]*?\/\/ <\/repository-settings>/;
  it('equals the template outside the settings block', () => {
    const copy = fs.readFileSync(path.join(root, 'scripts/check-changed.mts'), 'utf8');
    const template = fs.readFileSync(SCRIPT, 'utf8');
    expect(block.test(copy)).toBe(true);
    expect(block.test(template)).toBe(true);
    expect(copy.replace(block, '')).toBe(template.replace(block, ''));
  });

  it('maps a changed SKILL.md to the tests of its skill', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-changed-map-'));
    try {
      const sh = (...a: string[]) => spawnSync('git', [...a], { cwd: tmp, encoding: 'utf8' });
      fs.mkdirSync(path.join(tmp, 'node_modules/.bin'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'node_modules/.bin/vitest'), fake('vitest'), { mode: 0o755 });
      fs.mkdirSync(path.join(tmp, 'skills/grp/foo'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'test/skills/grp'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'scripts'));
      fs.copyFileSync(
        path.join(root, 'scripts/check-changed.mts'),
        path.join(tmp, 'scripts/check-changed.mts'),
      );
      fs.writeFileSync(path.join(tmp, 'skills/grp/foo/SKILL.md'), 'a\n');
      fs.writeFileSync(path.join(tmp, 'test/skills/grp/foo.test.ts'), '// foo SKILL.md\n');
      fs.writeFileSync(path.join(tmp, 'test/skills/grp/other.test.ts'), '// bar SKILL.md\n');
      fs.writeFileSync(path.join(tmp, '.gitignore'), 'node_modules\n');
      sh('init', '-q', '-b', 'main');
      sh('add', '.');
      sh('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i');
      fs.appendFileSync(path.join(tmp, 'skills/grp/foo/SKILL.md'), 'b\n');
      const r = spawnSync(
        process.execPath,
        ['scripts/check-changed.mts', '--no-cache', '--base=main'],
        {
          cwd: tmp,
          encoding: 'utf8',
          env: { ...process.env, DELIVER_BASE: '' },
        },
      );
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('ok');
      fs.writeFileSync(path.join(tmp, 'fail-vitest'), '');
      const failed = spawnSync(
        process.execPath,
        ['scripts/check-changed.mts', '--no-cache', '--base=main'],
        {
          cwd: tmp,
          encoding: 'utf8',
          env: { ...process.env, DELIVER_BASE: '' },
        },
      );
      expect(failed.stdout).toContain('vitest run --maxWorkers=');
      expect(failed.stdout).toContain('test/skills/grp/foo.test.ts');
      expect(failed.stdout).not.toContain('other.test.ts');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
