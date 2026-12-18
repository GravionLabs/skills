// The temp directory of one agent session of the loop (#1298): the session gets it as its `TMPDIR`, and it goes with
// everything in it when the session ends. All of them lie below one folder of the user in the temp dir, each beside a
// record `<name>.json` of its owner: the run and the session process. Only a directory this process made is ever removed:
// never a match by name pattern, never anything outside that folder.
import { randomBytes } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { hostname, tmpdir, userInfo } from 'node:os';
import path from 'node:path';

/** A Unix socket path holds about 104 bytes: a longer temp dir leaves tools of the session too little of it. */
const LONGEST_BASE = 60;

type Owner = {
  /** The run that made the directory, and the session process once it started. */
  pid: number;
  session?: number;
  /** Where these process ids mean something: the machine, and on Linux the pid namespace. */
  host: string;
};

export type Scratch = {
  dir: string;
  /** The variables that point a session at the directory (`TEMP` and `TMP` for Windows). */
  env: Record<string, string>;
  /** Names the session process in the record: while it lives, no later run removes the directory. */
  started(pid: number | undefined): void;
  /** Removes the directory and its record; returns why it could not, and a later run tries again. */
  remove(): string | undefined;
};

/** The folder of the user that holds every session directory. */
export function scratchRoot(
  base = tmpdir(),
  platform: NodeJS.Platform = process.platform,
  user = String(process.getuid?.() ?? userInfo().username),
): string {
  const short = platform !== 'win32' && base.length > LONGEST_BASE ? '/tmp' : base;
  return path.join(short, `dlv-${user.replace(/[^A-Za-z0-9_-]/g, '_')}`);
}

const host = (): string => {
  try {
    return `${hostname()} ${readlinkSync('/proc/self/ns/pid')}`;
  } catch {
    return hostname();
  }
};

/** A folder of this user that is no link: anything else in a shared temp dir could point the removal elsewhere. */
function trusted(dir: string): boolean {
  const found = lstatSync(dir);
  const uid = process.getuid?.();
  return found.isDirectory() && (uid === undefined || found.uid === uid);
}

/** A directory without write permission (a read-only cache) keeps its entries: give the owner the permission back. */
function writable(dir: string): void {
  if (!lstatSync(dir).isDirectory()) return;
  chmodSync(dir, 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory()) writable(path.join(dir, entry.name));
}

function drop(root: string, name: string): string | undefined {
  const dir = path.join(root, name);
  // never follows a link: a link in the directory goes, its target stays
  const rm = () => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  try {
    try {
      rm();
    } catch {
      writable(dir);
      rm();
    }
    rmSync(path.join(root, `${name}.json`), { force: true });
    return undefined;
  } catch (error) {
    return `${dir}: ${(error as Error).message.split('\n')[0]}`;
  }
}

// the directories of this process that still exist: a run that ends without the end of a session removes them too
const own = new Set<() => void>();
const removeOwn = () => {
  for (const remove of own) remove();
};

/** A new directory for one session. Throws when the temp dir cannot hold it safely. */
export function createScratch(root = scratchRoot()): Scratch {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!trusted(root)) throw new Error(`${root} is not a directory of this user`);
  const name = randomBytes(4).toString('hex');
  const dir = path.join(root, name);
  const record = path.join(root, `${name}.json`);
  const owner: Owner = { pid: process.pid, host: host() };
  // the record first: a directory without one is never removed
  writeFileSync(record, JSON.stringify(owner), { flag: 'wx' });
  mkdirSync(dir, { mode: 0o700 });
  const end = () => {
    const failed = drop(root, name);
    if (!failed) own.delete(end);
    return failed;
  };
  if (!process.listeners('exit').includes(removeOwn)) process.on('exit', removeOwn);
  own.add(end);
  return {
    dir,
    // CLAUDE_CODE_TMPDIR: Claude Code keeps its scratchpad there, not below TMPDIR
    env: { TMPDIR: dir, TEMP: dir, TMP: dir, CLAUDE_CODE_TMPDIR: dir },
    started(pid) {
      if (pid === undefined) return;
      try {
        writeFileSync(record, JSON.stringify({ ...owner, session: pid }));
      } catch {
        // the record keeps naming the run
      }
    },
    remove: end,
  };
}
