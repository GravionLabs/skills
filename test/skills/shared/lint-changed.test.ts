import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PwshWorker } from '../../helpers/pwsh-worker';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/shared/implementation/scripts/Format-Changed.ps1',
);
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;
// timeout: the tests start pwsh, which needs more than the 5 s default on a loaded machine
vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });

// the `-Lint` mode of Format-Changed.ps1: configured, default, disabled and failing commands, on fake tools
describe.skipIf(!hasPwsh || process.platform === 'win32')('Format-Changed.ps1 -Lint', () => {
  let worker: PwshWorker;
  let tmp: string;
  const bins = { ok: '', noProbe: '', gitOnly: '' };
  const repo = { langs: '', cfg: '', oxc: '', style: '' };
  const log = () => path.join(tmp, 'calls.log');
  const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd });
  const write = (cwd: string, rel: string, c = 'x') => {
    fs.mkdirSync(path.dirname(path.join(cwd, rel)), { recursive: true });
    fs.writeFileSync(path.join(cwd, rel), c);
  };
  const mkRepo = (name: string, files: string[]) => {
    const d = fs.mkdtempSync(path.join(tmp, `${name}-`));
    git(d, 'init', '-q', '-b', 'main');
    for (const f of files) write(d, f);
    return d;
  };

  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-')));
    worker = new PwshWorker(SCRIPT);
    // fake tools log their argv; a `--version` probe exits `probe`; `bad` always fails with 5
    const names = ['npx', 'uv', 'dotnet', 'cargo', 'golangci-lint', 'jb', 'one', 'two', 'bad'];
    for (const [k, probe] of [
      ['ok', 0],
      ['noProbe', 1],
    ] as const) {
      bins[k] = fs.mkdtempSync(path.join(tmp, `bin-${k}-`));
      for (const name of names)
        fs.writeFileSync(
          path.join(bins[k], name),
          `#!/bin/sh\ncase "$*" in *--version*) exit ${probe};; esac\n` +
            `{ printf '%s' ${name}; for a in "$@"; do printf '\\t%s' "$a"; done; echo; } >> "$FAKE_LOG"\n${
              name === 'bad' ? 'echo broken >&2; exit 5\n' : ''
            }`,
          { mode: 0o755 },
        );
    }
    bins.gitOnly = fs.mkdtempSync(path.join(tmp, 'bin-git-'));
    const gitPath = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    fs.symlinkSync(gitPath, path.join(bins.gitOnly, 'git'));
    repo.langs = mkRepo('langs', [
      'a.ts',
      'e.py',
      'F.cs',
      'App.slnx',
      'src/lib.rs',
      'cmd/main.go',
      'n.md',
    ]);
    repo.cfg = mkRepo('cfg', ['a.ts', 'A.cs', 'B.cs']);
    repo.oxc = mkRepo('oxc', ['.oxlintrc.json', 'biome.json', 'a.ts', 'c.html']);
    repo.style = mkRepo('style', [
      '.oxlintrc.json',
      'stylelint.config.mjs',
      'a.ts',
      'b.scss',
      'c.css',
    ]);
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  beforeEach(() => {
    fs.rmSync(log(), { force: true });
    fs.rmSync(path.join(repo.cfg, '.agents'), { recursive: true, force: true });
  });

  const go = (cwd: string, args: string[], bin = bins.ok) =>
    worker.run(args, {
      cwd,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log() },
    });
  const callLines = () =>
    fs.existsSync(log())
      ? fs
          .readFileSync(log(), 'utf8')
          .trimEnd()
          .split('\n')
          .map((l) => l.split('\t').join(' '))
      : [];
  const lint = (o: unknown) => write(repo.cfg, '.agents/config.json', JSON.stringify({ lint: o }));

  it.each([
    ['ts', 'npx --no-install eslint a.ts'],
    ['py', 'uv run ruff check e.py'],
    ['cs', 'dotnet format analyzers App.slnx --verify-no-changes --include F.cs'],
    // clippy lints the whole crate: no file is appended
    ['rs', 'cargo clippy --all-targets -- -D warnings'],
    ['go', 'golangci-lint run cmd/main.go'],
  ])('default %s runs its lint command read-only', async (lang, cmd) => {
    const r = await go(repo.langs, ['-Lint', '-Language', lang]);
    expect(r).toMatchObject({ status: 0, stdout: 'linted: 1 files\n' });
    expect(callLines()).toEqual([cmd]);
  });

  // plain JavaScript (detect-techstack `js`) takes the ts defaults, project-dependent ones included
  it.each([
    ['no linter config', 'langs', 'npx --no-install eslint a.ts'],
    ['an oxc project', 'oxc', 'npx --no-install oxlint --no-error-on-unmatched-pattern a.ts'],
  ] as const)('js lints with the ts default in %s', async (_name, key, cmd) => {
    const r = await go(repo[key], ['-Lint', '-Language', 'js']);
    expect(r).toMatchObject({ status: 0, stdout: 'linted: 1 files\n' });
    expect(callLines()).toEqual([cmd]);
  });

  it('js without a configured linter is skipped, not failed', async () => {
    const r = await go(repo.langs, ['-Lint', '-Language', 'js'], bins.noProbe);
    expect(r).toMatchObject({ status: 0, stdout: 'skipped: eslint not configured\n' });
    expect(callLines()).toEqual([]);
  });

  it.each([
    ['the ts entry when it has none of its own', { ts: { command: 'one {files}' } }, 'one a.ts'],
    [
      'its own entry before the ts one',
      { ts: { command: 'one {files}' }, js: { command: 'two {files}' } },
      'two a.ts',
    ],
  ])('js lints with %s', async (_name, entries, cmd) => {
    lint(entries);
    const r = await go(repo.cfg, ['-Lint', '-Language', 'js']);
    expect(r).toMatchObject({ status: 0, stdout: 'linted: 1 files\n' });
    expect(callLines()).toEqual([cmd]);
  });

  it('js names the ts entry in the error of an entry without a command', async () => {
    lint({ ts: false });
    const r = await go(repo.cfg, ['-Lint', '-Language', 'js']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("entry 'ts' has no 'command' command");
    expect(callLines()).toEqual([]);
  });

  // ADR 0008: stylelint.config.* adds Stylelint on .css/.scss
  it('lints changed .css and .scss with Stylelint once stylelint.config.* exists', async () => {
    const r = await go(repo.style, ['-Lint', '-Language', 'ng']);
    expect(r.status).toBe(0);
    expect(callLines()).toContain('npx --no-install stylelint b.scss c.css');
  });
  it('does not run Stylelint without a config', async () => {
    await go(repo.oxc, ['-Lint', '-Language', 'ng']);
    expect(callLines().join('\n')).not.toContain('stylelint');
  });

  // ADR 0006: .oxlintrc.json wins over a leftover biome.json; ng keeps eslint for the .html and inline .ts templates
  it.each([
    ['ts', ['npx --no-install oxlint --no-error-on-unmatched-pattern a.ts']],
    [
      'ng',
      [
        'npx --no-install oxlint --no-error-on-unmatched-pattern a.ts',
        'npx --no-install eslint a.ts c.html',
      ],
    ],
  ])('an oxc project lints %s with oxlint', async (lang, cmds) => {
    const r = await go(repo.oxc, ['-Lint', '-Language', lang]);
    expect(r.status).toBe(0);
    expect(callLines()).toEqual(cmds);
  });

  it('without -Language each language of the changed files runs its default', async () => {
    const r = await go(repo.langs, ['-Lint']);
    expect(r.status).toBe(0);
    expect(callLines()).toEqual([
      'npx --no-install eslint a.ts',
      'uv run ruff check e.py',
      'dotnet format analyzers App.slnx --verify-no-changes --include F.cs',
      'cargo clippy --all-targets -- -D warnings',
      'golangci-lint run cmd/main.go',
    ]);
  });

  it('a configured entry replaces the default; the commands run in order on the same files', async () => {
    lint({ cs: { command: ['one {files}', 'two --include={files}'] } });
    const r = await go(repo.cfg, ['-Lint', '-Language', 'cs']);
    expect(r).toMatchObject({ status: 0, stdout: 'linted: 2 files\n' });
    // no `extensions` in the entry: those of the built-in default (.cs) apply
    expect(callLines()).toEqual(['one A.cs B.cs', 'two --include=A.cs;B.cs']);
  });

  it('a configured command without {files} runs as it is', async () => {
    lint({ ts: { extensions: ['.ts'], command: 'one --all' } });
    await go(repo.cfg, ['-Lint', '-Language', 'ts']);
    expect(callLines()).toEqual(['one --all']);
  });

  it('lint false disables the run; the format key is not read', async () => {
    lint(false);
    const r = await go(repo.cfg, ['-Lint', '-Language', 'ts']);
    expect(r).toMatchObject({ status: 0, stdout: 'skipped: disabled\n' });
    expect(callLines()).toEqual([]);
  });

  it('a failing command stops the run with its exit code and passes its stderr', async () => {
    lint({ cs: { command: ['bad {files}', 'one {files}'] } });
    const r = await go(repo.cfg, ['-Lint', '-Language', 'cs']);
    expect(r.status).toBe(5);
    expect(r.stderr).toContain('broken');
    expect(callLines()).toEqual(['bad A.cs B.cs']);
  });

  it('a configured tool that is missing is an error', async () => {
    lint({ cs: { command: 'nosuchlinter {files}' } });
    const r = await go(repo.cfg, ['-Lint', '-Language', 'cs']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('nosuchlinter not found');
  });

  it('an entry without command is an error', async () => {
    lint({ cs: { extensions: ['.cs'] } });
    const r = await go(repo.cfg, ['-Lint', '-Language', 'cs']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("has no 'command'");
  });

  it('a default whose probe fails is skipped, not an error', async () => {
    const r = await go(repo.langs, ['-Lint', '-Language', 'py'], bins.noProbe);
    expect(r).toMatchObject({ status: 0, stdout: 'skipped: ruff not configured\n' });
    expect(callLines()).toEqual([]);
  });

  it('-Lint with -Check is rejected', async () => {
    const r = await go(repo.langs, ['-Lint', '-Check', '-Language', 'py']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('cannot be combined');
  });

  it('-WhatIf prints the lint steps and runs nothing', async () => {
    const r = await go(repo.langs, ['-Lint', '-Language', 'rs', '-WhatIf']);
    expect(JSON.parse(r.stdout)).toEqual([
      {
        tool: 'cargo',
        extensions: ['.rs'],
        requires: 'cargo clippy --version',
        commands: ['cargo clippy --all-targets -- -D warnings'],
      },
    ]);
    expect(callLines()).toEqual([]);
  });
});
