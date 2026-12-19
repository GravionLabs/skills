// Installs, removes or checks the github-quota gh wrapper (bin/gh) on macOS and Linux.
// Usage: node setup.mts setup|remove|status [--dir <dir>]   (default dir: ~/.local/bin)
// setup copies bin/gh to <dir>/gh, checks `gh --version` through it and prunes old logs; it refuses to overwrite a
// file that is not the wrapper and changes no shell profile: when <dir> is not on PATH before the real gh it prints
// the line to add. remove deletes the wrapper (only the wrapper). status says whether it is first on PATH.
// Exit 0 ok, 1 refused or failed, 2 usage error. Node >= 22.18 (erasable TypeScript, no dependencies).
import { spawnSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logDir, PREDECESSOR_MARKER, pruneLogs, SHIM_MARKER } from './log-format.mts';

const USAGE = 'usage: node setup.mts setup|remove|status [--dir <dir>]';
const SHIM = fileURLToPath(new URL('../bin/gh', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const CACHE_SCRIPT = fileURLToPath(new URL('./etag-cache.mts', import.meta.url));

/** bin/gh with the absolute path of the ETag cache script in its `cache_script=` line (a copy lives outside the skill). */
export function shimText(cacheScript = CACHE_SCRIPT): string {
  const quoted = `'${cacheScript.replaceAll("'", `'\\''`)}'`;
  return readFileSync(SHIM, 'utf8').replace(/^cache_script=$/m, () => `cache_script=${quoted}`);
}

/** 'shim' for a copy of the wrapper, 'predecessor' for the hand-made one it replaces (by line 2), else undefined. */
export function wrapperKind(file: string): 'shim' | 'predecessor' | undefined {
  try {
    const head = Buffer.alloc(512);
    const fd = openSync(file, 'r');
    const n = readSync(fd, head, 0, head.length, 0);
    closeSync(fd);
    const line2 = head.subarray(0, n).toString('utf8').split('\n', 2)[1];
    if (line2 === SHIM_MARKER) return 'shim';
    if (line2 === PREDECESSOR_MARKER) return 'predecessor';
  } catch {
    // unreadable: not ours
  }
  return undefined;
}

const isShim = (file: string) => wrapperKind(file) !== undefined;

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function real(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return resolve(dir);
  }
}

export type PathState = {
  dirIndex: number; // first PATH entry that is <dir>, -1 when absent
  firstGh?: string; // the gh a plain `gh` runs
  realGh?: string; // the first gh on PATH that is not the wrapper
  realIndex: number;
};

export function pathState(pathVar: string, dir: string): PathState {
  const entries = pathVar.split(delimiter).filter(Boolean);
  const target = real(dir);
  const state: PathState = { dirIndex: -1, realIndex: -1 };
  entries.forEach((entry, i) => {
    if (state.dirIndex < 0 && real(entry) === target) state.dirIndex = i;
    const gh = join(entry, 'gh');
    if (!isExecutable(gh)) return;
    state.firstGh ??= gh;
    if (state.realGh === undefined && real(entry) !== target && !isShim(gh)) {
      state.realGh = gh;
      state.realIndex = i;
    }
  });
  return state;
}

function fail(message: string, code = 1): never {
  console.error(`github-quota: ${message}`);
  process.exit(code);
}

function setup(dir: string, target: string) {
  if (existsSync(target) && !isShim(target))
    fail(`${target} is not the github-quota wrapper: refusing to overwrite it`);
  const state = pathState(process.env.PATH ?? '', dir);
  if (!state.realGh) fail('no gh on PATH: install the GitHub CLI first');
  mkdirSync(dir, { recursive: true });
  writeFileSync(target, shimText());
  chmodSync(target, 0o755);
  const check = spawnSync(target, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (check.status !== 0) {
    unlinkSync(target);
    fail(`gh --version failed through the wrapper, removed it again:\n${check.stderr}`);
  }
  pruneLogs(logDir());
  console.log(`installed: ${target}, in front of ${state.realGh}`);
  console.log(`gh --version through it: ${check.stdout.split('\n')[0]}`);
  if (state.dirIndex < 0 || state.dirIndex > state.realIndex) {
    console.log(
      `${dir} is not on PATH before ${state.realGh}. Add this line to your shell profile (setup changes none):`,
    );
    console.log(`export PATH="${dir}:$PATH"`);
  }
  console.log(`log: ${logDir()}`);
  console.log(
    `remove: node ${SELF} remove${dir === defaultDir() ? '' : ` --dir ${dir}`} (or delete ${target})`,
  );
}

function remove(target: string) {
  if (!existsSync(target)) return console.log(`not installed: ${target}`);
  if (!isShim(target)) fail(`${target} is not the github-quota wrapper: refusing to delete it`);
  unlinkSync(target);
  console.log(`removed: ${target} (the log stays in ${logDir()})`);
}

function status(dir: string, target: string) {
  const state = pathState(process.env.PATH ?? '', dir);
  const kind = existsSync(target) ? wrapperKind(target) : undefined;
  const installed = kind !== undefined;
  const label = { shim: 'installed', predecessor: 'hand-made predecessor (setup replaces it)' };
  console.log(`wrapper: ${target} ${kind ? label[kind] : 'not installed'}`);
  const first = installed && state.firstGh !== undefined && real(state.firstGh) === real(target);
  console.log(`first on PATH: ${first ? 'yes' : 'no'} (gh runs ${state.firstGh ?? 'nothing'})`);
  console.log(`real gh: ${state.realGh ?? 'none'}`);
  console.log(`log: ${logDir()}`);
}

const defaultDir = () => join(process.env.HOME || homedir(), '.local/bin');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === '--help' || mode === '-h') {
    console.log(USAGE);
    process.exit(0);
  }
  if (!['setup', 'remove', 'status'].includes(mode ?? '')) fail(USAGE, 2);
  let dir = defaultDir();
  if (rest.length === 2 && rest[0] === '--dir') dir = resolve(rest[1]);
  else if (rest.length) fail(USAGE, 2);
  if (process.platform === 'win32') fail('Windows is not supported yet (macOS and Linux only)');
  const target = join(dir, 'gh');
  if (mode === 'setup') setup(dir, target);
  else if (mode === 'remove') remove(target);
  else status(dir, target);
}
