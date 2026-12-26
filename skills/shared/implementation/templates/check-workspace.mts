// The gate `check:changed` of a pnpm workspace (references/gate.md): copy this file and `changed-paths.json` to
// `scripts/` and wire `"check:changed": "node scripts/check-workspace.mts --local"` (Node >= 22.18, no build).
// Three forms:
//   --local         a session: the selected packages build and typecheck; tests of the changed packages only
//   --base=<ref>    a pull request into the release branch: the changed packages and every package that depends on them
//   --all           everything: after the merge into the release branch and before a release
// The root scripts of ALWAYS and every `checks` entry of `.agents/config.json` run in all three. The rules for paths
// outside the packages are `changed-paths.json` beside this file, so CI can run the copy of both of the base commit.
// Anything the selection does not know runs everything: a path no rule and no package covers, a missing base,
// unreadable rules. The output names what runs, what is left out and why; a failed step prints its output.
// Base: --base, else $DELIVER_BASE, else `deliver.base` of `.agents/config.json`, else origin/release/next,
// origin/HEAD, main/master. An empty `--base=` is a missing base. GATE_MAX_WORKERS limits the parallel work.
// Repository settings live in the marked block below; keep the rest equal.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as path from 'node:path';

// <repository-settings>
// Root scripts that run whatever changed.
const ALWAYS = ['format:check', 'lint'];
// Package scripts, run in this order for the selected packages.
const STEPS = ['build', 'typecheck', 'test', 'e2e'];
// The files of the selection: a change to one runs everything.
const SELECTION = ['scripts/check-workspace.mts', 'scripts/changed-paths.json'];
// </repository-settings>

// Changes that always run everything, whatever the rules file says.
const EVERYTHING: Rule[] = [
  {
    paths: ['pnpm-lock.yaml', 'package.json', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs'],
    why: 'the dependencies and scripts of the whole workspace',
  },
  { paths: ['.github/workflows/'], why: 'what CI runs and when' },
  { paths: [...SELECTION, '.agents/config.json'], why: 'the gate and its selection' },
];

interface Rule {
  paths: string[];
  why: string;
  changes?: string[]; // packages whose code or shipped files these are: their dependents run too
  tests?: string[]; // packages whose tests only read these files
}
interface Rules {
  everything?: Rule[];
  rules?: Rule[];
  browserTests?: Record<string, string>; // package folder -> folder of its browser tests
}
interface Package {
  name: string | undefined;
  uses: string[]; // folders of the workspace packages it depends on
}
type Selection =
  | { all: string }
  | {
      changed: Map<string, string>;
      read: Map<string, string>;
      reached: Map<string, string>;
      browser: Set<string>; // packages whose browser tests changed
    };

const run = (cmd: string, args: string[], env = process.env) => {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    env,
    shell: process.platform === 'win32',
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    status: r.error ? 1 : (r.status ?? 1),
    out: r.stdout ?? '',
    output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`,
  };
};
const git = (...args: string[]) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? '' };
};
const resolves = (ref: string) => git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).ok;

export function workers(env = process.env): number {
  const n = Number(env.GATE_MAX_WORKERS);
  if (Number.isInteger(n) && n >= 1) return n;
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

interface Config {
  deliver?: { base?: unknown };
  checks?: { name?: string; command: string | string[] }[];
}
function config(): Config {
  if (!existsSync('.agents/config.json')) return {};
  return JSON.parse(readFileSync('.agents/config.json', 'utf8')) as Config;
}

function baseRef(argv: string[], cfg: Config): string {
  const flag = argv.find((a) => a.startsWith('--base='));
  if (flag) return flag.slice('--base='.length);
  const configured =
    process.env.DELIVER_BASE?.trim() ||
    (typeof cfg.deliver?.base === 'string' ? cfg.deliver.base : '');
  // A bare branch name means the remote one: the local branch is missing or stale.
  if (configured)
    return resolves(`refs/remotes/origin/${configured}`) ? `origin/${configured}` : configured;
  const found = [
    'origin/release/next',
    'origin/HEAD',
    'origin/main',
    'origin/master',
    'main',
    'master',
  ];
  return found.find(resolves) ?? '';
}

// The files that differ from where the branch left `base`, deleted and uncommitted ones too; undefined without a base.
function changedSince(base: string): string[] | undefined {
  if (!base) return undefined;
  const fork = git('merge-base', base, 'HEAD');
  if (!fork.ok) return undefined;
  const diff = git('diff', '--name-only', '--no-renames', '-z', fork.out.trim(), '--');
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
  if (!diff.ok || !untracked.ok) return undefined;
  return [...new Set(`${diff.out}${untracked.out}`.split('\0').filter(Boolean))];
}

interface Settings {
  catalog?: Record<string, string>;
  catalogs?: Record<string, Record<string, string>>;
  overrides?: Record<string, string>;
}
// The catalogs and overrides as pnpm reads them. The output holds registry tokens: it is never printed.
function settings(): Settings {
  const r = run('pnpm', ['config', 'list', '--json']);
  try {
    if (r.status === 0) return JSON.parse(r.out) as Settings;
  } catch {
    // The message of the parser quotes the text.
  }
  throw new Error('pnpm cannot show its settings');
}

// The packages of the workspace by their folder, without the root.
function workspace(): Map<string, Package> {
  const r = run('pnpm', ['-r', 'list', '--depth', '-1', '--json']);
  if (r.status !== 0) throw new Error(`pnpm cannot list the workspace: ${r.output.trim()}`);
  const root = process.cwd();
  const { catalog, catalogs, overrides } = settings();
  const manifests = new Map<string, Record<string, unknown>>();
  const top = JSON.parse(readFileSync('package.json', 'utf8'));
  // Some versions of pnpm apply the overrides of this file and do not show them.
  if (
    !overrides &&
    existsSync('pnpm-workspace.yaml') &&
    /(?:^|[{,])\s*(["']?)overrides\1\s*:/m.test(readFileSync('pnpm-workspace.yaml', 'utf8'))
  )
    throw new Error('pnpm does not show the overrides of pnpm-workspace.yaml');
  // pnpm 10 and older take overrides from the root package.json too. Which source wins depends on the version: all count.
  const forced = [top.resolutions, top.pnpm?.overrides, overrides].flatMap((o) =>
    Object.entries((o ?? {}) as Record<string, string>),
  );
  for (const { path: dir } of JSON.parse(r.out) as { path: string }[]) {
    const rel = path.relative(root, dir).split(path.sep).join('/');
    if (rel) manifests.set(rel, JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')));
  }
  const folders = new Map([...manifests].map(([dir, m]) => [m.name as string, dir]));
  // Deepest first: a path into a package belongs to the innermost one.
  const dirs = [...manifests.keys()].sort((a, b) => b.length - a.length);
  // The package a specifier points to whatever its key says: `workspace:` or `npm:` alias, a path, or a catalog
  // entry that is one of these.
  const target = (from: string, key: string, spec: string): string | undefined => {
    if (spec.startsWith('catalog:')) {
      const name = spec.slice('catalog:'.length) || 'default';
      const entry = catalogs?.[name]?.[key] ?? (name === 'default' ? catalog?.[key] : undefined);
      if (entry === undefined || entry.startsWith('catalog:'))
        throw new Error(`pnpm shows no entry for "${key}": "${spec}" of ${from || 'an override'}`);
      return target(from, key, entry);
    }
    const [, protocol, rest] = /^(workspace:|npm:|link:|file:)?(.*)$/s.exec(spec)!;
    if (protocol !== 'npm:' && (/^\.{0,2}\//.test(rest!) || /^(link|file):$/.test(protocol ?? ''))) {
      const to = path.relative(root, path.resolve(root, from, rest!)).split(path.sep).join('/');
      return dirs.find((dir) => to === dir || to.startsWith(`${dir}/`));
    }
    if (protocol !== 'workspace:' && protocol !== 'npm:') return undefined;
    const at = rest!.lastIndexOf('@');
    if (protocol === 'npm:') return folders.get(at > 0 ? rest!.slice(0, at) : rest!);
    if (at <= 0) return undefined; // only a range: the key is the name
    const found = folders.get(rest!.slice(0, at));
    if (!found) throw new Error(`${from} depends on "${spec}", which is no package of the workspace`);
    return found;
  };
  // `$name` in an override stands for what the root package.json has for that dependency.
  const referenced = (spec: string): string[] => {
    if (!spec.startsWith('$')) return [spec];
    const found = ['dependencies', 'devDependencies', 'optionalDependencies']
      .map((k) => top[k]?.[spec.slice(1)] as string | undefined)
      .filter((s) => s !== undefined);
    if (!found.length) throw new Error(`the override "${spec}" is no dependency of the root package.json`);
    return found;
  };
  // What the overrides make of a dependency, whatever range or parent they are limited to. Their paths start at
  // the root.
  const overridden = (name: string) =>
    forced
      .filter(([selector]) => /(?:^|[^ @]>)((?:@[^/]+\/)?[^@>]+)(?:@[^@]*)?$/.exec(selector)?.[1] === name)
      .flatMap(([, spec]) => referenced(spec).map((s) => target('', name, s)));
  return new Map(
    [...manifests].sort().map(([dir, m]) => [
      dir,
      {
        name: m.name as string | undefined,
        uses: ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
          .flatMap((k) => Object.entries((m[k] ?? {}) as Record<string, string>))
          .flatMap(([n, spec]) =>
            [folders.get(n), target(dir, n, spec), ...overridden(n)].filter((d) => d !== undefined),
          ),
      },
    ]),
  );
}

// A pattern is a file or a folder that ends with `/`; `*` stands for any text within one segment.
function matches(pattern: string, file: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${source}${pattern.endsWith('/') ? '' : '$'}`).test(file);
}
const hit = (rule: Rule, file: string) => rule.paths.some((p) => matches(p, file));

// Throws for rules this script does not fully understand; the gate then runs everything.
function loadRules(packages: Map<string, Package>): Rules {
  const rules = JSON.parse(
    readFileSync(path.join(import.meta.dirname, 'changed-paths.json'), 'utf8'),
  ) as Rules;
  const unknown = (value: object, known: string[]) => {
    const key = Object.keys(value).find((k) => !known.includes(k));
    if (key) throw new Error(`unknown key "${key}"`);
  };
  const isPackage = (dir: string) => {
    if (!packages.has(dir)) throw new Error(`a rule names "${dir}", which is no package`);
  };
  const isPattern = (pattern: string) => {
    if (pattern.includes('**')) throw new Error(`"**" is not supported: "${pattern}"`);
  };
  unknown(rules, ['everything', 'rules', 'browserTests']);
  for (const rule of [...(rules.everything ?? []), ...(rules.rules ?? [])]) {
    if (!rule.why || !Array.isArray(rule.paths) || !rule.paths.length)
      throw new Error('a rule needs paths and a reason');
    unknown(rule, ['paths', 'why', 'changes', 'tests']);
    rule.paths.forEach(isPattern);
    [...(rule.changes ?? []), ...(rule.tests ?? [])].forEach(isPackage);
  }
  Object.keys(rules.browserTests ?? {}).forEach(isPackage);
  Object.values(rules.browserTests ?? {}).forEach(isPattern);
  return rules;
}

function select(files: string[], packages: Map<string, Package>, rules: Rules): Selection {
  const changed = new Map<string, string>();
  const read = new Map<string, string>();
  const note = (map: Map<string, string>, dir: string, why: string) =>
    map.has(dir) || map.set(dir, why);
  // The deepest folder first, for a package inside a package.
  const folders = [...packages.keys()].sort((a, b) => b.length - a.length);
  for (const file of files) {
    const all = [...EVERYTHING, ...(rules.everything ?? [])].find((r) => hit(r, file));
    if (all) return { all: `${file} changed: ${all.why}` };
    const own = folders.find((dir) => file.startsWith(`${dir}/`));
    if (own) note(changed, own, file);
    const found = (rules.rules ?? []).filter((r) => hit(r, file));
    for (const r of found) {
      for (const dir of r.changes ?? []) note(changed, dir, `${file}: ${r.why}`);
      for (const dir of r.tests ?? []) note(read, dir, `${file}: ${r.why}`);
    }
    if (!own && !found.length) return { all: `no rule and no package covers ${file}` };
  }
  const reached = new Map<string, string>();
  const queue = [...changed.keys()];
  for (const dir of queue) {
    for (const [other, { uses }] of packages) {
      if (changed.has(other) || reached.has(other) || !uses.includes(dir)) continue;
      reached.set(other, `depends on ${dir}`);
      queue.push(other);
    }
  }
  const browser = new Set(
    Object.entries(rules.browserTests ?? {})
      .filter(([, folder]) => files.some((f) => matches(folder.replace(/\/?$/, '/'), f)))
      .map(([dir]) => dir),
  );
  return { changed, read, reached, browser };
}

// The package folders a step runs for. In a session, tests stay with the changed packages; CI runs the rest.
function targets(
  step: string,
  selection: Exclude<Selection, { all: string }>,
  packages: Map<string, Package>,
  local: boolean,
): string[] {
  const { changed, read, reached, browser } = selection;
  return [...packages.keys()].filter((dir) => {
    if (local && step === 'e2e') return browser.has(dir);
    if (local && step === 'test') return changed.has(dir) || read.has(dir);
    return changed.has(dir) || read.has(dir) || reached.has(dir);
  });
}

function describe(
  selection: Exclude<Selection, { all: string }>,
  packages: Map<string, Package>,
  local: boolean,
): string {
  const { changed, read, reached } = selection;
  const lines = [...packages.keys()].map((dir) => {
    if (changed.has(dir)) return `changed: ${dir} (${changed.get(dir)})`;
    if (read.has(dir)) return `read by tests: ${dir} (${read.get(dir)})`;
    if (reached.has(dir)) return `reached: ${dir} (${reached.get(dir)})`;
    return `left out: ${dir} (nothing it has, reads or depends on changed)`;
  });
  for (const step of STEPS) {
    const dirs = targets(step, selection, packages, local);
    lines.push(`${step}: ${dirs.join(', ') || 'left out (no package of the selection)'}`);
  }
  if (local) {
    const only = [...reached.keys()].filter((dir) => !read.has(dir));
    lines.push(
      `left to CI (--local): tests of the reached packages (${only.join(', ') || 'none'}); ` +
        'browser tests, unless they changed themselves',
    );
  }
  return lines.join('\n');
}

// `filters` undefined: every package. An empty list never reaches pnpm: without a filter it would run all of them.
function stepArgs(step: string, filters: string[] | undefined): string[] {
  const parallel = step === 'test' || step === 'e2e' ? 1 : workers();
  // The dependencies of a selected package are built too, or its build finds nothing to import.
  const suffix = step === 'build' ? '...' : '';
  return [
    '-r',
    ...(filters ?? []).flatMap((f) => ['--filter', `${f}${suffix}`]),
    `--workspace-concurrency=${parallel}`,
    '--if-present',
    'run',
    step,
  ];
}

function main(): number {
  const argv = process.argv.slice(2);
  const unknown = argv.find((a) => !['--all', '--local'].includes(a) && !a.startsWith('--base='));
  if (unknown) {
    console.log(`check:changed: unknown argument ${unknown}`);
    return 2;
  }
  const top = git('rev-parse', '--show-toplevel');
  if (!top.ok) {
    console.log('check:changed: not a git repository');
    return 2;
  }
  process.chdir(top.out.trim());
  let cfg: Config;
  let rootScripts: Record<string, string>;
  try {
    cfg = config();
    rootScripts =
      (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> })
        .scripts ?? {};
  } catch (e) {
    console.log(`check:changed: ${(e as Error).message}`);
    return 2;
  }
  const local = argv.includes('--local');
  let packages = new Map<string, Package>();
  let selection: Selection = { all: '--all' };
  if (!argv.includes('--all')) {
    const base = baseRef(argv, cfg);
    const files = changedSince(base);
    if (!files) selection = { all: `there is no base to compare with (${base || 'none found'})` };
    else {
      console.log(`difference to ${base}: ${files.length} files`);
      try {
        packages = workspace();
        selection = select(files, packages, loadRules(packages));
      } catch (e) {
        selection = { all: `the selection failed: ${(e as Error).message}` };
      }
    }
  }
  console.log(
    'all' in selection
      ? `everything runs: ${selection.all}`
      : describe(selection, packages, local),
  );

  const failed: string[] = [];
  const env = { ...process.env, VITEST_MAX_WORKERS: process.env.VITEST_MAX_WORKERS ?? `${workers()}` };
  const report = (name: string, r: { status: number; output: string }) => {
    if (r.status === 0) return;
    failed.push(name);
    console.log(
      `=== check:changed ${name}: FAILED (exit ${r.status}) ===\n${r.output.replace(/\s+$/, '')}`,
    );
  };
  for (const script of ALWAYS) {
    if (rootScripts[script]) report(script, run('pnpm', ['run', script], env));
    else console.log(`${script}: left out (package.json has no such script)`);
  }
  for (const step of STEPS) {
    let filters: string[] | undefined;
    if (!('all' in selection)) {
      filters = targets(step, selection, packages, local).map(
        (dir) => packages.get(dir)?.name ?? `{./${dir}}`,
      );
      if (!filters.length) continue;
    }
    report(step, run('pnpm', stepArgs(step, filters), env));
  }
  for (const check of cfg.checks ?? []) {
    for (const command of [check.command].flat()) {
      const r = spawnSync(command, { shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      report(`check ${check.name ?? command}`, {
        status: r.status ?? 1,
        output: `${r.stdout ?? ''}${r.stderr ?? ''}`,
      });
    }
  }
  if (failed.length) {
    console.log(`check:changed failed: ${failed.join(', ')}`);
    return 1;
  }
  console.log('check:changed: ok');
  return 0;
}

process.exitCode = main();
