// The limits of a parallel deliver run: at most `limit` role sessions at once (`Slots`) and one merge at a time per
// repository and base branch (`MergeLocks`). Waiters are served in order. A run of one repository has one `Slots` of
// `deliver.parallel` (`--parallel`). An Objective run shares one `Slots` of `deliver.maxSessions` (`--max-sessions`)
// across its repositories: each repository holds a view (`within`) of `deliver.parallel` that takes every slot from
// the shared one too. With `machineSessions` every holder also takes a slot of the machine-wide pool (machine-slots.mts).

import type { MachineSlots } from './machine-slots.mts';

/**
 * At most `limit` holders at a time. `onChange` hears the number of holders after every change. With `shared`, a
 * holder takes one of these slots and then one of `shared`; `active` counts those that hold both.
 */
export class Slots {
  readonly limit: number;
  #onChange: (active: number) => void;
  #shared: Slots | undefined;
  /** The own limit of a view; a slot of `#shared` is taken only while one of these is held. */
  #own: Slots | undefined;
  #machine: { pool: MachineSlots; onWait: () => void; stopped: () => boolean } | undefined;
  #active = 0;
  #waiting: (() => void)[] = [];
  constructor(limit: number, onChange: (active: number) => void = () => {}, shared?: Slots) {
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error('the limit is a whole number from 1');
    this.limit = shared ? Math.min(limit, shared.limit) : limit;
    this.#onChange = onChange;
    this.#shared = shared;
    if (shared) this.#own = new Slots(this.limit);
  }

  /** A view of these slots for one repository: at most `limit` of them, with its own count and `onChange`. */
  within(limit: number, onChange: (active: number) => void = () => {}): Slots {
    return new Slots(limit, onChange, this);
  }

  /** Adds the machine layer: after a slot here, a holder also takes one of the machine-wide `pool`. */
  withMachine(pool: MachineSlots, onWait: () => void, stopped: () => boolean): this {
    this.#machine = { pool, onWait, stopped };
    return this;
  }

  get active(): number {
    return this.#active;
  }

  /** Resolves once a slot is free; the returned function frees it again (a second call does nothing). */
  async acquire(): Promise<() => void> {
    const free = await this.#local();
    const machine = this.#machine;
    if (!machine) return free;
    try {
      const freeMachine = await machine.pool.acquire(machine.onWait, machine.stopped);
      let freed = false;
      return () => {
        if (freed) return;
        freed = true;
        freeMachine();
        free();
      };
    } catch (error) {
      free();
      throw error;
    }
  }

  async #local(): Promise<() => void> {
    if (this.#shared) return this.#both(this.#shared);
    if (this.#active >= this.limit) await new Promise<void>((turn) => this.#waiting.push(turn));
    else this.#active += 1;
    this.#onChange(this.#active);
    let freed = false;
    return () => {
      if (freed) return;
      freed = true;
      const next = this.#waiting.shift();
      // the slot passes straight to the next waiter: the count stays
      if (next) next();
      else {
        this.#active -= 1;
        this.#onChange(this.#active);
      }
    };
  }

  /** Takes a slot of the view, then one of the shared slots: a repository at its limit holds none of the others'. */
  async #both(shared: Slots): Promise<() => void> {
    const freeOwn = await this.#own!.acquire();
    const freeShared = await shared.acquire();
    this.#active += 1;
    this.#onChange(this.#active);
    let freed = false;
    return () => {
      if (freed) return;
      freed = true;
      this.#active -= 1;
      this.#onChange(this.#active);
      freeShared();
      freeOwn();
    };
  }

  /** Runs `work` in a slot and frees it afterwards, also when `work` throws. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    const free = await this.acquire();
    try {
      return await work();
    } finally {
      free();
    }
  }
}

/**
 * A slot that one piece of work holds and can give up for a while (`outside`): the gate of a leaf (#1652) runs without
 * the lock of its repository, and the step goes on once it holds the slot again.
 */
export class Lease {
  #free: (() => void) | undefined;
  readonly slots: Pick<Slots, 'acquire'>;
  constructor(slots: Pick<Slots, 'acquire'>) {
    this.slots = slots;
  }

  /** Runs `work` holding a slot and frees it afterwards, also when `work` throws. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.#free = await this.slots.acquire();
    try {
      return await work();
    } finally {
      this.#release();
    }
  }

  /** Runs `work` without the slot that `run` holds, and takes a slot again before it returns or throws. */
  async outside<T>(work: () => Promise<T>): Promise<T> {
    const held = this.#free !== undefined;
    this.#release();
    try {
      return await work();
    } finally {
      if (held) this.#free = await this.slots.acquire();
    }
  }

  #release(): void {
    const free = this.#free;
    this.#free = undefined;
    free?.();
  }
}

/** One lock per repository and base branch: a merge changes the base, so the next one reads its gate afterwards. */
export class MergeLocks {
  #locks = new Map<string, Slots>();

  of(repo: string, base: string): Slots {
    const key = `${repo}@${base}`;
    let lock = this.#locks.get(key);
    if (!lock) {
      lock = new Slots(1);
      this.#locks.set(key, lock);
    }
    return lock;
  }
}
