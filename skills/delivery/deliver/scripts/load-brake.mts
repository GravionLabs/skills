// The load brake (`deliver.maxLoad`): before a role session starts, the 1-minute load average divided by the core
// count must not be above the limit. It applies to the start only; running sessions are not touched.
import os from 'node:os';

export type LoadReader = () => number;

/** The 1-minute load average per core. */
export const machineLoad: LoadReader = () => os.loadavg()[0]! / os.availableParallelism();

export type BrakeOptions = {
  /** Above this load per core a session waits; 0 turns the brake off. */
  maxLoad: number;
  read?: LoadReader;
  /** Called once per wait round, with the load. */
  onWait?: (load: number) => void;
  stopped?: () => boolean;
  /** Milliseconds between two reads (default 60 000). */
  pollMs?: number;
};

/** Resolves when the load is at or below the limit, or the run was stopped. */
export async function waitForLoad(options: BrakeOptions): Promise<void> {
  const { maxLoad, read = machineLoad, onWait, stopped = () => false, pollMs = 60_000 } = options;
  if (maxLoad <= 0) return;
  for (;;) {
    if (stopped()) return;
    const load = read();
    if (load <= maxLoad) return;
    onWait?.(load);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
