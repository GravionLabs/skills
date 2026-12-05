// The machine-wide pool of session slots (`deliver.machineSessions`): one lock file per slot in
// `<agent-events dir>/slots/`, shared by every loop of the user. A lock file holds the pid of its holder; a lock of a
// dead process is stale and is taken over. Pids of other hosts do not occur: the directory is per user and machine.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { eventsDirectory } from './event-dir.mts';

/** `<agent-events dir>/slots`; `undefined` when the platform has no per-user directory. */
export function slotsDirectory(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dir = eventsDirectory(env);
  return dir && path.join(dir, 'slots');
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const GUARD_STALE_MS = 10_000;

export type MachineSlotsOptions = {
  /** How often a waiting acquire looks again (ms). */
  pollMs?: number;
  /** The pid that counts as the holder; default: this process. */
  pid?: number;
};

export class MachineSlots {
  readonly limit: number;
  #dir: string;
  #pollMs: number;
  #pid: number;
  /** One acquire at a time per instance, in order: only the first waiter polls the files. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(dir: string, limit: number, options: MachineSlotsOptions = {}) {
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error('the limit is a whole number from 1');
    this.limit = limit;
    this.#dir = dir;
    this.#pollMs = options.pollMs ?? 500;
    this.#pid = options.pid ?? process.pid;
  }

  #file = (n: number) => path.join(this.#dir, `slot-${n}.lock`);

  /** The pid in a lock file; `undefined` when it is gone or not written yet. */
  #holder(file: string): number | undefined | 'unreadable' {
    try {
      const pid = Number(readFileSync(file, 'utf8').split('\n')[0]);
      return Number.isInteger(pid) && pid > 0 ? pid : 'unreadable';
    } catch {
      return undefined;
    }
  }

  /** Creates the lock file; false when it exists. */
  #create(file: string, token: string): boolean {
    try {
      writeFileSync(file, `${this.#pid}\n${token}\n`, { flag: 'wx' });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
  }

  /** Removes a stale lock under a guard file, so two takers do not delete each other's fresh lock. */
  #reclaim(file: string, token: string): boolean {
    const guard = `${file}.guard`;
    try {
      writeFileSync(guard, token, { flag: 'wx' });
    } catch {
      try {
        if (Date.now() - statSync(guard).mtimeMs > GUARD_STALE_MS) rmSync(guard, { force: true });
      } catch {
        // gone
      }
      return false;
    }
    try {
      const holder = this.#holder(file);
      if (holder === undefined) return this.#create(file, token);
      if (holder === 'unreadable') {
        // a lock that is being written: stale only when it stays empty for long
        if (Date.now() - statSync(file).mtimeMs <= GUARD_STALE_MS) return false;
      } else if (alive(holder)) return false;
      rmSync(file, { force: true });
      return this.#create(file, token);
    } catch {
      return false;
    } finally {
      rmSync(guard, { force: true });
    }
  }

  /** One pass over the slots: the release function of the first one taken, else `undefined`. */
  tryAcquire(): (() => void) | undefined {
    mkdirSync(this.#dir, { recursive: true });
    for (let n = 1; n <= this.limit; n++) {
      const file = this.#file(n);
      const token = randomUUID();
      if (this.#create(file, token) || this.#reclaim(file, token)) {
        let freed = false;
        return () => {
          if (freed) return;
          freed = true;
          // only our own lock: a file that was taken over after we were thought dead stays
          try {
            if (readFileSync(file, 'utf8').split('\n')[1] === token) rmSync(file, { force: true });
          } catch {
            // gone
          }
        };
      }
    }
    return undefined;
  }

  /**
   * Waits for a free slot and returns its release function. `onWait` is called once when none is free; with
   * `stopped` true the wait ends and the release function does nothing.
   */
  acquire(
    onWait: () => void = () => {},
    stopped: () => boolean = () => false,
  ): Promise<() => void> {
    const mine = this.#turn.then(async () => {
      let told = false;
      for (;;) {
        if (stopped()) return () => {};
        const free = this.tryAcquire();
        if (free) return free;
        if (!told) {
          told = true;
          onWait();
        }
        await new Promise((tick) => setTimeout(tick, this.#pollMs));
      }
    });
    this.#turn = mine.catch(() => {});
    return mine;
  }
}
