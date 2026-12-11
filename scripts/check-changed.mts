// The gate `check:changed` (references/gate.md): copy to `scripts/check-changed.mts` and wire it as
// the package script `"check:changed": "node scripts/check-changed.mts"` (Node >= 22.18, no build).
// Steps on the changed files (diff against the merge-base with the base, plus untracked files):
// format check, lint, typecheck, related tests, then every `checks` entry of `.agents/config.json`.
// Success prints one line; a failed step prints its full output (only that step) and the exit is 1.
// A pass is cached under `<git-common-dir>/check-changed/` (key: content of the changed files, deleted files, base commit,
// merge base, step list), so worktrees and agents share it; only passes are cached. A hit prints `cached pass`.
// Usage: node scripts/check-changed.mts [--base=<ref>] [--no-cache]   (GATE_MAX_WORKERS limits the test workers)
// Base: --base, else $DELIVER_BASE (the loop sets it), else `deliver.base` of `.agents/config.json`, else
// origin/release/next when it exists, else origin/HEAD, else main/master. The gate asks no server.
// A tool that `package.json` lists (or whose config file exists) but `node_modules/.bin` lacks fails its step.
// Repository settings (type-check command, test mapping) live in the marked block below; keep the rest equal.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as path from 'node:path';

// <repository-settings>
// `tsc -p test --noEmit` is the typecheck of this repository (`pnpm run typecheck`): the root tsconfig.json has no inputs
const TYPECHECK = { config: 'test/tsconfig.json', args: ['-p', 'test', '--noEmit'] };
// skills/<group>/<name>/<file>: the tests under test/skills/<group>/ whose text names <name> and the base name of the file
const testsFor = (file: string): string[] => {
  const m = /^skills\/([^/]+)\/([^/]+)\/(.+)$/.exec(file);
  if (!m) return [];
  const [, group, name, rest] = m;
  const base = path.basename(rest);
  const dir = `test/skills/${group}`;
  if (!existsSync(dir)) return [];
  return (readdirSync(dir, { recursive: true, encoding: 'utf8' }) as string[])
    .filter((f) => /\.test\.[mc]?[jt]s$/.test(f))
    .map((f) => `${dir}/${f.split(path.sep).join('/')}`)
    .filter((f) => {
      const text = readFileSync(f, 'utf8');
      return text.includes(name) && text.includes(base);
    });
};
// </repository-settings>

interface Step {
  name: string;
  run: () => { status: number | null; output: string } | undefined; // undefined: step not applicable
}

const git = (...args: string[]) => {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};
const lines = (s: string) => s.split('\n').filter(Boolean);

function configBase(): string | undefined {
  const file = path.resolve('.agents/config.json');
  if (!existsSync(file)) return undefined;
  try {
    const base = (JSON.parse(readFileSync(file, 'utf8')) as { deliver?: { base?: unknown } })
      .deliver?.base;
    return typeof base === 'string' && base ? base : undefined;
  } catch {
    return undefined; // a broken config is reported by configChecks
  }
}

// A bare branch name (the loop sets DELIVER_BASE=release/next) means the remote one: the local branch is missing or stale.
const remoteFirst = (ref: string) =>
  git('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${ref}`).ok ? `origin/${ref}` : ref;

function baseRef(argv: string[]): string {
  const flag = argv.find((a) => a.startsWith('--base='));
  if (flag) return flag.slice('--base='.length);
  const fromEnv = process.env.DELIVER_BASE?.trim();
  if (fromEnv) return remoteFirst(fromEnv);
  const configured = configBase();
  if (configured) return remoteFirst(configured);
  for (const ref of [
    'origin/release/next',
    'origin/HEAD',
    'origin/main',
    'origin/master',
    'main',
    'master',
  ])
    if (git('rev-parse', '--verify', '--quiet', ref).ok) return ref;
  throw new Error('no base branch found; pass --base=<ref>');
}

export function changedFiles(base: string): string[] {
  const mb = git('merge-base', base, 'HEAD');
  if (!mb.ok) throw new Error(`git merge-base ${base} HEAD failed: ${mb.err}`);
  const diff = git('diff', '--name-only', '--diff-filter=d', mb.out);
  const untracked = git('ls-files', '--others', '--exclude-standard');
  if (!diff.ok || !untracked.ok) throw new Error(`git failed: ${diff.err || untracked.err}`);
  return [...new Set([...lines(diff.out), ...lines(untracked.out)])].filter((f) => existsSync(f));
}

export function workers(env = process.env): number {
  const n = Number(env.GATE_MAX_WORKERS);
  if (Number.isInteger(n) && n >= 1) return n;
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

const bin = (tool: string) => {
  const dir = path.resolve('node_modules/.bin');
  return ['', '.cmd'].some((e) => existsSync(path.join(dir, tool + e))) ? tool : undefined;
};

const CONFIG_FILES: Record<string, RegExp> = {
  oxfmt: /^\.oxfmtrc/,
  oxlint: /^\.oxlintrc/,
  biome: /^biome\.jsonc?$/,
  prettier: /^\.prettierrc|^prettier\.config\./,
  eslint: /^eslint\.config\.|^\.eslintrc/,
  stylelint: /^stylelint\.config\.|^\.stylelintrc/,
  vitest: /^vitest\.config\./,
  jest: /^jest\.config\./,
  tsc: /^tsconfig\.json$/,
};
const packageNames = (): Set<string> => {
  try {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<
      string,
      Record<string, string>
    >;
    return new Set(
      ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((k) =>
        Object.keys(pkg[k] ?? {}),
      ),
    );
  } catch {
    return new Set();
  }
};
// The repository names a tool when package.json lists it (tsc: `typescript`) or its config file exists.
const named = (t: string): boolean => {
  const pkgName = t === 'tsc' ? 'typescript' : t;
  return (
    packageNames().has(pkgName) ||
    readdirSync('.').some((f) => CONFIG_FILES[t]?.test(f) && existsSync(f))
  );
};
type Result = { status: number | null; output: string };
type Picked = { tool: string } | { missing: Result } | undefined; // undefined: the repository names no tool
const pick = (...names: string[]): Picked => {
  const found = names.find((n) => bin(n));
  if (found) return { tool: found };
  const wanted = names.find(named);
  if (!wanted) return undefined;
  return {
    missing: {
      status: 1,
      output: `${wanted} is named by this repository but is not in node_modules/.bin; install the dependencies (pnpm install).`,
    },
  };
};

function exec(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      PATH: `${path.resolve('node_modules/.bin')}${path.delimiter}${process.env.PATH}`,
    },
  });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`;
  return { status: r.error ? 1 : r.status, output };
}

const ext = (files: string[], re: RegExp) => files.filter((f) => re.test(f));
const FORMAT = /\.(m?[jt]sx?|cjs|cts|json|jsonc|css|scss|html|md|ya?ml)$/;
const LINT = /\.(m?[jt]sx?|cjs|cts)$/;
const STYLES = /\.(css|scss)$/;
const toolStep = (picked: Picked, run: (t: string) => Result): Result | undefined =>
  !picked ? undefined : 'missing' in picked ? picked.missing : run(picked.tool);

export function steps(files: string[]): Step[] {
  const out: Step[] = [];
  const fmtFiles = ext(files, FORMAT);
  const lintFiles = ext(files, LINT);
  out.push({
    name: 'format',
    run: () => {
      if (!fmtFiles.length) return undefined;
      return toolStep(pick('oxfmt', 'biome', 'prettier'), (t) => {
        if (t === 'oxfmt')
          return exec(t, ['--check', '--no-error-on-unmatched-pattern', ...fmtFiles]);
        if (t === 'biome') return exec(t, ['format', '--no-errors-on-unmatched', ...fmtFiles]);
        return exec(t, ['--check', '--ignore-unknown', ...fmtFiles]);
      });
    },
  });
  out.push({
    name: 'lint',
    run: () => {
      if (!lintFiles.length) return undefined;
      return toolStep(pick('oxlint', 'biome', 'eslint'), (t) => {
        if (t === 'oxlint') return exec(t, ['--no-error-on-unmatched-pattern', ...lintFiles]);
        if (t === 'biome') return exec(t, ['lint', '--no-errors-on-unmatched', ...lintFiles]);
        return exec(t, ['--no-warn-ignored', ...lintFiles]);
      });
    },
  });
  const styleFiles = ext(files, STYLES);
  out.push({
    name: 'stylelint',
    run: () => {
      if (!styleFiles.length) return undefined;
      return toolStep(pick('stylelint'), (t) => exec(t, styleFiles));
    },
  });
  out.push({
    name: 'typecheck',
    run: () => {
      if (!lintFiles.length || !existsSync(TYPECHECK.config)) return undefined;
      return toolStep(pick('tsc'), (t) => exec(t, TYPECHECK.args));
    },
  });
  out.push({
    name: 'tests',
    run: () => {
      const mapped = [...new Set(files.flatMap((f) => (LINT.test(f) ? [] : testsFor(f))))].filter(
        (f) => existsSync(f),
      );
      if (!lintFiles.length && !mapped.length) return undefined;
      const n = String(workers());
      const picked = pick('vitest', 'jest');
      if (!picked) return undefined;
      if ('missing' in picked) return picked.missing;
      const runs: Result[] = [];
      if (picked.tool === 'vitest') {
        if (lintFiles.length)
          runs.push(exec('vitest', ['related', '--run', `--maxWorkers=${n}`, ...lintFiles]));
        if (mapped.length) runs.push(exec('vitest', ['run', `--maxWorkers=${n}`, ...mapped]));
      } else {
        runs.push(
          exec('jest', [
            '--findRelatedTests',
            `--maxWorkers=${n}`,
            '--passWithNoTests',
            ...lintFiles,
            ...mapped,
          ]),
        );
      }
      return {
        status: runs.find((r) => r.status !== 0)?.status ?? 0,
        output: runs.map((r) => r.output).join(''),
      };
    },
  });
  return out;
}

export function configChecks(): { name: string; command: string[] }[] {
  const file = path.resolve('.agents/config.json');
  if (!existsSync(file)) return [];
  const cfg = JSON.parse(readFileSync(file, 'utf8')) as {
    checks?: { name?: string; command: string | string[] }[];
  };
  return (cfg.checks ?? []).map((c) => ({
    name: c.name ?? String(Array.isArray(c.command) ? c.command[0] : c.command),
    command: Array.isArray(c.command) ? c.command : [c.command],
  }));
}

// Cache key: content of the changed files (name + bytes), names of deleted files, base commit, merge base, step list.
export function cacheKey(files: string[], base: string, stepList: string[]): string {
  const h = createHash('sha256');
  const baseSha = git('rev-parse', '--verify', base);
  const mb = git('merge-base', base, 'HEAD');
  const deleted = lines(
    git('diff', '--name-only', '--diff-filter=D', mb.ok ? mb.out : base).out,
  ).sort();
  h.update(`base\0${baseSha.ok ? baseSha.out : base}\0merge-base\0${mb.ok ? mb.out : ''}\0`);
  h.update(`deleted\0${deleted.join('\n')}\0steps\0${stepList.join('\n')}\0`);
  for (const f of [...files].sort()) h.update(`file\0${f}\0`).update(readFileSync(f)).update('\0');
  return h.digest('hex');
}

function cacheFile(key: string): string | undefined {
  const dir = git('rev-parse', '--git-common-dir');
  return dir.ok ? path.join(path.resolve(dir.out), 'check-changed', key) : undefined;
}

function main(): number {
  const argv = process.argv.slice(2);
  let files: string[];
  let base: string;
  try {
    base = baseRef(argv);
    files = changedFiles(base);
  } catch (e) {
    console.error(`check-changed: ${(e as Error).message}`);
    return 2;
  }
  let checks: ReturnType<typeof configChecks>;
  try {
    checks = configChecks();
  } catch (e) {
    console.error(`check-changed: .agents/config.json: ${(e as Error).message}`);
    return 2;
  }
  const stepList = [
    ...steps(files).map((s) => s.name),
    ...checks.map((c) => `check ${c.name}: ${c.command.join(' && ')}`),
  ];
  const cache = argv.includes('--no-cache')
    ? undefined
    : cacheFile(cacheKey(files, base, stepList));
  if (cache && existsSync(cache)) {
    console.log('cached pass');
    return 0;
  }
  const failed: string[] = [];
  const report = (name: string, r: { status: number | null; output: string } | undefined) => {
    if (!r || r.status === 0) return;
    failed.push(name);
    console.log(
      `=== check:changed ${name}: FAILED (exit ${r.status}) ===\n${r.output.replace(/\s+$/, '')}`,
    );
  };
  for (const s of steps(files)) report(s.name, s.run());
  for (const c of checks) {
    for (const cmd of c.command) {
      const r = spawnSync(cmd, { shell: true, encoding: 'utf8' });
      report(`check ${c.name}`, {
        status: r.status ?? 1,
        output: `${r.stdout ?? ''}${r.stderr ?? ''}`,
      });
    }
  }
  if (failed.length) {
    console.log(`check:changed failed: ${failed.join(', ')}`);
    return 1;
  }
  if (cache) {
    try {
      mkdirSync(path.dirname(cache), { recursive: true });
      writeFileSync(cache, `${new Date().toISOString()}\n`);
    } catch {
      // an unwritable cache only costs the next run
    }
  }
  console.log(`check:changed: ok (${files.length} changed file${files.length === 1 ? '' : 's'})`);
  return 0;
}

process.exitCode = main();
