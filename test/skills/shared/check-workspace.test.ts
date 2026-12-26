import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const templates = path.resolve(__dirname, '../../../skills/shared/implementation/templates');
const posix = process.platform !== 'win32';

// The sample workspace: `shared` is used by `editor`, which the app `web` uses; `docs-site` is used by nothing.
const PACKAGES: Record<string, { name: string; uses: string[] }> = {
  'packages/shared': { name: '@s/shared', uses: [] },
  'packages/editor': { name: '@s/editor', uses: ['@s/shared'] },
  'apps/web': { name: '@s/web', uses: ['@s/editor'] },
  'apps/docs-site': { name: '@s/docs-site', uses: [] },
};
const SCRIPTS = ['build', 'typecheck', 'test', 'e2e'];
const RULES = {
  rules: [
    { paths: ['docs/'], tests: ['apps/docs-site'], why: 'the site is built from docs/' },
    { paths: ['LICENSE'], why: 'nothing reads it' },
  ],
  browserTests: { 'apps/web': 'apps/web/e2e/' },
};

// Records every `run` call and fails the step named by FAIL.
const FAKE_PNPM = `#!/bin/sh
for last; do :; done
case " $* " in
  ' config '*) printf '%s\\n' "$SETTINGS" ;;
  *' list '*) printf '%s\\n' "[{\\"path\\":\\"$PWD\\"}${Object.keys(PACKAGES)
    .map((dir) => `,{\\"path\\":\\"$PWD/${dir}\\"}`)
    .join('')}]" ;;
  *)
    printf '%s\\n' "$*" >> "$CALLS"
    if [ "$last" = "$FAIL" ]; then echo "$last says no" >&2; exit 1; fi ;;
esac
`;

describe.skipIf(!posix)('check-workspace.mts', () => {
  let tmp: string;
  let repo: string;
  let calls: string;
  const sh = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: repo,
      encoding: 'utf8',
    });
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-workspace-'));
    repo = path.join(tmp, 'repo');
    calls = path.join(tmp, 'calls');
    fs.mkdirSync(path.join(tmp, 'bin'));
    fs.writeFileSync(path.join(tmp, 'bin/pnpm'), FAKE_PNPM, { mode: 0o755 });
    fs.mkdirSync(repo);
    write(
      'package.json',
      JSON.stringify({ private: true, scripts: { 'format:check': 'true', lint: 'true' } }),
    );
    write(
      'pnpm-workspace.yaml',
      'packages:\n  - packages/*\n  - apps/*\nverifyDepsBeforeRun: false\n',
    );
    write(
      'log.cjs',
      `require('fs').appendFileSync(process.env.CALLS, process.argv[2] + ' ' + require('./' + require('path').relative(__dirname, process.cwd()) + '/package.json').name + '\\n');\n`,
    );
    for (const [dir, { name, uses }] of Object.entries(PACKAGES)) {
      const scripts = Object.fromEntries(SCRIPTS.map((s) => [s, `node ../../log.cjs ${s}`]));
      const dependencies = Object.fromEntries(uses.map((u) => [u, 'workspace:*']));
      write(`${dir}/package.json`, JSON.stringify({ name, scripts, dependencies }));
      write(`${dir}/src/index.ts`, 'export {};\n');
    }
    write('docs/guide.md', '# Guide\n');
    write('LICENSE', 'x\n');
    write('scripts/changed-paths.json', JSON.stringify(RULES));
    fs.copyFileSync(
      path.join(templates, 'check-workspace.mts'),
      path.join(repo, 'scripts/check-workspace.mts'),
    );
    sh('init', '-q', '-b', 'main');
    sh('add', '.');
    sh('commit', '-q', '-m', 'init');
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  beforeEach(() => {
    sh('reset', '-q', '--hard', 'main');
    sh('clean', '-q', '-fd');
    fs.rmSync(calls, { force: true });
  });

  const gate = (
    args: string[] = ['--base=main'],
    {
      env = {},
      realPnpm = false,
      script = path.join(repo, 'scripts/check-workspace.mts'),
    }: { env?: Record<string, string>; realPnpm?: boolean; script?: string } = {},
  ) => {
    const r = spawnSync(process.execPath, [script, ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: realPnpm ? process.env.PATH : `${path.join(tmp, 'bin')}:${process.env.PATH}`,
        CALLS: calls,
        SETTINGS: '{}',
        DELIVER_BASE: '',
        ...env,
      },
    });
    const log = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [];
    return { status: r.status, out: r.stdout, log };
  };
  // What a recorded call of a step was filtered to; `all` for a call without filter, undefined without a call.
  const filtered = (log: string[], step: string) => {
    const line = log.find((l) => l.startsWith('-r ') && l.endsWith(` run ${step}`));
    if (!line) return undefined;
    const names = [...line.matchAll(/--filter (\S+)/g)].map((m) => m[1]);
    return names.length ? names.sort() : 'all';
  };
  const change = (file: string) => write(file, 'changed\n');
  const everything = (log: string[]) => SCRIPTS.map((s) => filtered(log, s));
  const ALL = ['all', 'all', 'all', 'all'];

  it('runs a leaf package alone, and names what it leaves out', () => {
    change('apps/docs-site/src/index.ts');
    const r = gate();
    expect(r.status).toBe(0);
    expect(everything(r.log)).toEqual([
      ['@s/docs-site...'],
      ['@s/docs-site'],
      ['@s/docs-site'],
      ['@s/docs-site'],
    ]);
    expect(r.log).toEqual(expect.arrayContaining(['run format:check', 'run lint']));
    expect(r.out).toContain(
      'left out: packages/shared (nothing it has, reads or depends on changed)',
    );
  });

  it('runs a shared package with every package that depends on it, also indirectly', () => {
    change('packages/shared/src/index.ts');
    const r = gate();
    const dependents = ['@s/editor', '@s/shared', '@s/web'];
    expect(filtered(r.log, 'test')).toEqual(dependents);
    expect(filtered(r.log, 'typecheck')).toEqual(dependents);
    expect(filtered(r.log, 'e2e')).toEqual(dependents);
    expect(r.out).toContain('reached: apps/web (depends on packages/editor)');
  });

  // Commits, away from `main`, a dependency of docs-site on `shared` under another key.
  const alias = (spec: string) => {
    sh('checkout', '-q', '--detach');
    const file = 'apps/docs-site/package.json';
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, file), 'utf8'));
    write(file, JSON.stringify({ ...manifest, devDependencies: { core: spec } }));
    sh('commit', '-q', '-a', '-m', 'alias');
    change('packages/shared/src/index.ts');
  };

  it.each([
    'workspace:@s/shared@*',
    'workspace:../../packages/shared',
    'link:../../packages/shared',
    'file:../../packages/shared',
    '../../packages/shared',
    'npm:@s/shared@*',
  ])('reaches a dependent that names the package as "%s"', (spec) => {
    alias(spec);
    const r = gate(['--base=HEAD']);
    expect(r.out).toContain('reached: apps/docs-site (depends on packages/shared)');
    expect(filtered(r.log, 'test')).toContain('@s/docs-site');
  });

  it('runs everything for a workspace alias of no package', () => {
    alias('workspace:@s/gone@*');
    const r = gate(['--base=HEAD']);
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain('which is no package of the workspace');
  });

  it.each([
    ['catalog:', { catalog: { core: 'npm:@s/shared@^1.0.0' } }],
    ['catalog:other', { catalogs: { other: { core: 'npm:@s/shared@^1.0.0' } } }],
    ['^1.0.0', { overrides: { '@s/docs-site@>=0>core@^1': 'workspace:@s/shared@*' } }],
    ['^1.0.0', { overrides: { core: 'catalog:' }, catalog: { core: 'npm:@s/shared@^1.0.0' } }],
  ])('reaches a dependent of "%s" through the settings %j', (spec, settings) => {
    alias(spec);
    const r = gate(['--base=HEAD'], { env: { SETTINGS: JSON.stringify(settings) } });
    expect(r.out).toContain('reached: apps/docs-site (depends on packages/shared)');
    expect(filtered(r.log, 'test')).toContain('@s/docs-site');
  });

  it.each([
    ['{}', 'pnpm shows no entry for "core"'],
    ['token=secret', 'pnpm cannot show its settings'],
  ])('runs everything for a catalog entry and the settings %s', (settings, why) => {
    alias('catalog:');
    const r = gate(['--base=HEAD'], { env: { SETTINGS: settings } });
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain(why);
    expect(r.out).not.toContain('secret');
  });

  // Commits, away from `main`, a root package.json and the override `core: $core` of docs-site.
  const reference = (root: object) => {
    alias('^1.0.0');
    write('package.json', JSON.stringify({ private: true, ...root }));
    sh('commit', '-q', '-m', 'root', 'package.json');
  };
  const shown = { SETTINGS: JSON.stringify({ overrides: { core: '$ref' } }) };

  it.each([
    [{ dependencies: { ref: 'workspace:@s/shared@*' } }, shown],
    [{ devDependencies: { ref: 'link:./packages/shared' } }, shown],
    [
      { optionalDependencies: { ref: 'npm:@s/shared@*' }, pnpm: { overrides: { core: '$ref' } } },
      {},
    ],
    [{ resolutions: { core: 'link:./packages/shared' } }, {}],
  ])('follows an override through the root package.json %j', (root, env) => {
    reference(root);
    const r = gate(['--base=HEAD'], { env });
    expect(r.out).toContain('reached: apps/docs-site (depends on packages/shared)');
  });

  it('runs everything for an override that references no root dependency', () => {
    reference({});
    const r = gate(['--base=HEAD'], { env: shown });
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain('the override "$ref" is no dependency of the root package.json');
  });

  it.each(['overrides:\n  core: link:./packages/shared\n', '"overrides": { core: "-" }\n'])(
    'runs everything for overrides that pnpm does not show: %j',
    (yaml) => {
      alias('^1.0.0');
      fs.appendFileSync(path.join(repo, 'pnpm-workspace.yaml'), yaml);
      sh('commit', '-q', '-m', 'overrides', 'pnpm-workspace.yaml');
      const r = gate(['--base=HEAD']);
      expect(everything(r.log)).toEqual(ALL);
      expect(r.out).toContain('pnpm does not show the overrides of pnpm-workspace.yaml');
    },
  );

  it('reads catalogs and overrides from the real pnpm', () => {
    sh('checkout', '-q', '--detach');
    fs.appendFileSync(
      path.join(repo, 'pnpm-workspace.yaml'),
      'catalog:\n  core: npm:@s/shared@^1.0.0\noverrides:\n  core2: link:./packages/shared\n  core3: $ref\n',
    );
    // No scripts: only the selection is under test.
    write(
      'package.json',
      JSON.stringify({ private: true, dependencies: { ref: 'workspace:@s/shared@*' } }),
    );
    for (const [dir, dependencies] of [
      ['apps/docs-site', { core: 'catalog:' }],
      ['apps/web', { core2: '*' }],
      ['packages/editor', { core3: '*' }],
    ] as const)
      write(`${dir}/package.json`, JSON.stringify({ name: PACKAGES[dir]!.name, dependencies }));
    sh('commit', '-q', '-a', '-m', 'settings');
    change('packages/shared/src/index.ts');
    const r = gate(['--local', '--base=HEAD'], { realPnpm: true });
    expect(r.out).toContain('reached: apps/docs-site (depends on packages/shared)');
    expect(r.out).toContain('reached: apps/web (depends on packages/shared)');
    expect(r.out).toContain('reached: packages/editor (depends on packages/shared)');
  });

  it.each(['everything', 'rules'])('a folder pattern with `*` matches in `%s`', (key) => {
    const copy = fs.mkdtempSync(path.join(tmp, 'selector-'));
    fs.copyFileSync(
      path.join(templates, 'check-workspace.mts'),
      path.join(copy, 'check-workspace.mts'),
    );
    const rule = { paths: ['packages/*/config/'], why: 'read by all' };
    fs.writeFileSync(
      path.join(copy, 'changed-paths.json'),
      JSON.stringify({ [key]: [key === 'rules' ? { ...rule, tests: ['apps/docs-site'] } : rule] }),
    );
    change('packages/shared/config/x.json');
    const r = gate(['--base=main'], { script: path.join(copy, 'check-workspace.mts') });
    if (key === 'everything') expect(everything(r.log)).toEqual(ALL);
    else expect(filtered(r.log, 'test')).toContain('@s/docs-site');
    expect(r.out).toContain('read by all');
  });

  it('--local leaves the tests of reached packages and the browser tests to CI', () => {
    change('packages/shared/src/index.ts');
    const r = gate(['--local', '--base=main']);
    expect(filtered(r.log, 'typecheck')).toEqual(['@s/editor', '@s/shared', '@s/web']);
    expect(filtered(r.log, 'test')).toEqual(['@s/shared']);
    expect(filtered(r.log, 'e2e')).toBeUndefined();
    expect(r.out).toContain(
      'left to CI (--local): tests of the reached packages (packages/editor, apps/web)',
    );
  });

  it('--local runs the browser tests that changed themselves', () => {
    change('apps/web/e2e/open.spec.ts');
    expect(filtered(gate(['--local', '--base=main']).log, 'e2e')).toEqual(['@s/web']);
  });

  it('docs only run the tests that read them; a path without readers runs no package', () => {
    change('docs/guide.md');
    const docs = gate();
    expect(filtered(docs.log, 'test')).toEqual(['@s/docs-site']);
    expect(docs.out).toContain('the site is built from docs/');
    fs.rmSync(calls);
    sh('checkout', '-q', 'docs/guide.md');
    change('LICENSE');
    const license = gate();
    // No step may reach pnpm without a filter: that would run every package.
    expect(license.log).toEqual(['run format:check', 'run lint']);
    expect(license.out).toContain('test: left out (no package of the selection)');
  });

  it.each([
    ['pnpm-lock.yaml', 'the dependencies and scripts'],
    ['.github/workflows/ci.yml', 'what CI runs'],
    ['scripts/changed-paths.json', 'the gate and its selection'],
    ['tools/gen.sh', 'no rule and no package covers tools/gen.sh'],
  ])('a change of %s runs everything', (file, why) => {
    write(file, file.endsWith('.json') ? JSON.stringify(RULES, null, 1) : 'changed\n');
    const r = gate();
    expect(r.status).toBe(0);
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain('everything runs: ');
    expect(r.out).toContain(why);
  });

  it('a deleted file counts as a change', () => {
    fs.rmSync(path.join(repo, 'apps/docs-site/src/index.ts'));
    expect(filtered(gate().log, 'test')).toEqual(['@s/docs-site']);
  });

  it.each(['nope', ''])('runs everything for the missing base "%s"', (base) => {
    const r = gate([`--base=${base}`]);
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain('everything runs: there is no base to compare with');
  });

  it('--all runs everything without a change', () => {
    expect(everything(gate(['--all']).log)).toEqual(ALL);
  });

  it.each([
    ['{', 'JSON'],
    ['{"rules":[{"paths":["x"],"why":"y","tests":["apps/gone"]}]}', 'no package'],
    ['{"rules":[{"paths":["x"]}]}', 'a reason'],
    ['{"ignore":[]}', 'unknown key "ignore"'],
    ['{"everything":[{"paths":["packages/**/config/"],"why":"y"}]}', '"**" is not supported'],
  ])('unreadable rules %s run everything', (rules, why) => {
    // Rules of a base commit: a copy of the selection outside the repository, as in CI.
    const copy = fs.mkdtempSync(path.join(tmp, 'selector-'));
    fs.copyFileSync(
      path.join(templates, 'check-workspace.mts'),
      path.join(copy, 'check-workspace.mts'),
    );
    fs.writeFileSync(path.join(copy, 'changed-paths.json'), rules);
    change('apps/docs-site/src/index.ts');
    const r = gate(['--base=main'], { script: path.join(copy, 'check-workspace.mts') });
    expect(everything(r.log)).toEqual(ALL);
    expect(r.out).toContain(why);
  });

  it('a failed step prints its output, the later steps still run and the exit is 1', () => {
    change('apps/docs-site/src/index.ts');
    const r = gate(['--base=main'], { env: { FAIL: 'typecheck' } });
    expect(r.status).toBe(1);
    expect(r.out).toContain('=== check:changed typecheck: FAILED (exit 1) ===\ntypecheck says no');
    expect(r.out).toContain('check:changed failed: typecheck');
    expect(filtered(r.log, 'test')).toEqual(['@s/docs-site']);
  });

  it('the rules template is understood by the script', () => {
    const copy = fs.mkdtempSync(path.join(tmp, 'selector-'));
    for (const f of ['check-workspace.mts', 'changed-paths.json'])
      fs.copyFileSync(path.join(templates, f), path.join(copy, f));
    change('apps/docs-site/src/index.ts');
    const r = gate(['--base=main'], { script: path.join(copy, 'check-workspace.mts') });
    expect(filtered(r.log, 'test')).toEqual(['@s/docs-site']);
  });

  it('with the real pnpm the scripts of the selected packages run, dependencies built first', () => {
    change('packages/editor/src/index.ts');
    const r = gate(['--local', '--base=main'], { realPnpm: true });
    expect(r.out).not.toContain('everything runs');
    expect(r.status).toBe(0);
    expect(r.log.filter((l) => l.startsWith('build ')).sort()).toEqual([
      'build @s/editor',
      'build @s/shared',
      'build @s/web',
    ]);
    expect(r.log.indexOf('build @s/shared')).toBeLessThan(r.log.indexOf('build @s/editor'));
    expect(r.log.filter((l) => l.startsWith('test '))).toEqual(['test @s/editor']);
    expect(r.log.filter((l) => l.startsWith('e2e '))).toEqual([]);
  });
});
