#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// A `cargo` shim that lets a fixed number of builds run at the same time for one user on one machine. Install it as a link named
// `cargo` to this file in a directory that stands first on the PATH; it runs the next `cargo` of the PATH after itself.
// Settings: ~/.config/gravionlabs/cargo-slots.json, { "slots": 2, "memoryMax": "16G" }. No memory limit by default.
// Linux and macOS, Node 22.18 or newer.
//
// A slot is an exclusive SQLite transaction, so an fcntl lock: the operating system releases it when this process ends, however
// it ends, and no child process inherits it.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  constants,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeSync,
} from 'node:fs';
import { constants as osConstants, homedir } from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// `b`, `c`, `d` and `t` are cargo's own short names
const BUILDS = new Set([
  'build',
  'b',
  'check',
  'c',
  'clippy',
  'test',
  't',
  'bench',
  'doc',
  'd',
  'rustc',
  'install',
  'nextest',
]);
const OPTIONS_WITH_VALUE = new Set(['--color', '--config', '--explain', '-Z', '-C']);
const DEFAULT_SLOTS = 2;
const HELD = 'CARGO_SLOTS_HELD';
const VIA = 'CARGO_SLOTS_VIA';
// more shims in one chain of processes than any nested build needs: something loops
const MAX_DEPTH = 32;

const say = (line: string) => writeSync(2, `cargo-slots: ${line}\n`);

function fail(line: string, code = 1): never {
  say(line);
  process.exit(code);
}

function subcommand(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (OPTIONS_WITH_VALUE.has(args[i])) i++;
    else if (!/^[-+]/.test(args[i])) return args[i];
  }
  return undefined;
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** What VIA hands down: the call, the cargos already run for it, and the number of shims above this one. */
type Chain = { call: string; ran: string[]; depth: number };

/**
 * The chain of this call. A wrapper such as the shim of kache takes the first `cargo` of the PATH, which is this one again: it
 * passes the same arguments on in the same directory, and only then is `ran` kept. Every other call below a cargo, such as a
 * build started by `cargo run`, is a new one.
 */
function chain(args: string[]): Chain {
  const call = createHash('sha256')
    .update(JSON.stringify([process.cwd(), ...args]))
    .digest('hex');
  const above: Chain = JSON.parse(process.env[VIA] || '{"call":"","ran":[],"depth":0}');
  if (above.depth >= MAX_DEPTH) {
    fail(
      `${MAX_DEPTH} cargo calls below each other: a wrapper behind the shim may change the arguments`,
    );
  }
  return { call, ran: above.call === call ? above.ran : [], depth: above.depth + 1 };
}

/** The next `cargo` after this shim on the PATH that was not run for this call, so a wrapper's second round goes one further. */
function nextCargo(shimDirs: Set<string>, self: string, ran: string[]): string {
  const all = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.resolve(dir || '.', 'cargo'));
  let after = -1;
  const others = all.flatMap((file, i) => {
    if (!isExecutable(file)) return [];
    if (realpathSync(file) !== self) return [{ file, i }];
    shimDirs.add(path.dirname(file));
    if (after < 0) after = i;
    return [];
  });
  const behind = others.filter((other) => other.i > after).map((other) => other.file);
  const found = behind.find((file) => !ran.includes(file)) ?? ran.at(-1);
  if (!found) fail('no other cargo on the PATH', 127);
  return found;
}

function settings(): { slots: number; memoryMax?: string } {
  const file = path.join(homedir(), '.config', 'gravionlabs', 'cargo-slots.json');
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { slots: DEFAULT_SLOTS };
    throw error;
  }
  let config: { slots?: unknown; memoryMax?: unknown };
  try {
    config = JSON.parse(text) ?? {};
  } catch {
    fail(`${file} is no valid JSON`);
  }
  const slots = config.slots === undefined ? DEFAULT_SLOTS : config.slots;
  if (typeof slots !== 'number' || !Number.isInteger(slots) || slots < 1) {
    fail(`"slots" in ${file} must be a whole number of at least 1, not ${JSON.stringify(slots)}`);
  }
  const { memoryMax } = config;
  if (memoryMax !== undefined && (typeof memoryMax !== 'string' || !memoryMax)) {
    fail(`"memoryMax" in ${file} must be a size such as "16G", not ${JSON.stringify(memoryMax)}`);
  }
  return { slots, memoryMax: memoryMax as string | undefined };
}

/** Takes the lock of one slot file, or returns undefined when another process holds it. */
function tryLock(file: string) {
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    db.exec('BEGIN EXCLUSIVE');
    return db;
  } catch (error) {
    db.close();
    if ((error as { errcode?: number }).errcode === 5) return undefined; // SQLITE_BUSY
    throw error;
  }
}

/** True when this cargo was started by a build that still holds its slot. */
function isNested(): boolean {
  const held = process.env[HELD];
  if (!held) return false;
  try {
    const free = tryLock(held);
    free?.close();
    return !free;
  } catch {
    return false;
  }
}

async function takeSlot(slots: number): Promise<{ file: string; lock: DatabaseSync }> {
  const dir = path.join(homedir(), '.cache', 'gravionlabs', 'cargo-slots');
  mkdirSync(dir, { recursive: true });
  for (let waiting = false; ; waiting = true) {
    for (let n = 1; n <= slots; n++) {
      const file = path.join(dir, `slot-${n}.lock`);
      const lock = tryLock(file);
      if (lock) return { file, lock };
    }
    if (!waiting) say(`waiting for a free build slot (${slots} in use)`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** The command line that runs `command` in a scope with the memory limit, or `command` itself when there can be none. */
function limited(command: string[], memoryMax: string): string[] {
  const scope = [
    '--user',
    '--scope',
    '--quiet',
    '--collect',
    '-p',
    `MemoryMax=${memoryMax}`,
    '-p',
    'MemorySwapMax=0',
  ];
  let reason = '';
  // systemd 254 and newer expands ${VAR} in the arguments unless told not to; older ones do not know the option
  for (const extra of [['--expand-environment=no'], []]) {
    const args = [...scope, ...extra, '--'];
    const probe = spawnSync('systemd-run', [...args, 'true'], {
      encoding: 'utf8',
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    if (probe.status === 0) return ['systemd-run', ...args, ...command];
    reason = probe.error
      ? 'systemd-run is missing'
      : `systemd-run cannot create the scope: ${probe.stderr.trim().split('\n')[0]}`;
    if (probe.error) break;
  }
  say(`no memory limit, ${reason}`);
  return command;
}

function run([file, ...args]: string[], env: NodeJS.ProcessEnv): void {
  const child = spawn(file, args, { stdio: 'inherit', env });
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const;
  for (const signal of signals) process.on(signal, () => child.kill(signal));
  child.on('error', (error) => fail(`cannot run ${file}: ${error.message}`, 126));
  child.on('exit', (code, signal) => {
    if (!signal) process.exit(code ?? 1);
    // end the same way as cargo did, so the caller sees the signal
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
    setTimeout(() => process.exit(128 + osConstants.signals[signal]), 100);
  });
}

const args = process.argv.slice(2);
const self = realpathSync(import.meta.filename);
const shimDirs = new Set<string>();
const { call, ran, depth } = chain(args);
const cargo = nextCargo(shimDirs, self, ran);
const env: NodeJS.ProcessEnv = {
  ...process.env,
  [VIA]: JSON.stringify({ call, ran: [...ran, cargo], depth }),
};

if (BUILDS.has(subcommand(args) ?? '') && !isNested()) {
  const { slots, memoryMax } = settings();
  const slot = await takeSlot(slots);
  // the build gets a PATH without the shim: what it starts needs no slot, and keeps the file descriptors of cargo's jobserver,
  // which Node would close
  env['PATH'] = (env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((dir) => !shimDirs.has(path.resolve(dir || '.')))
    .join(path.delimiter);
  env[HELD] = slot.file;
  const command = [cargo, ...args];
  run(memoryMax && process.platform === 'linux' ? limited(command, memoryMax) : command, env);
  // the lock lives as long as its connection: keep it reachable until the process ends
  process.on('exit', () => slot.lock.close());
} else if (process.execve) {
  // no slot to hold: become cargo, so signals and file descriptors reach it as without the shim
  process.execve(cargo, [cargo, ...args], env);
} else {
  run([cargo, ...args], env);
}
