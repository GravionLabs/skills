// The load brake (load-brake.mts): no session starts above the limit, one does below it.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { skill } from './deliver/run-loop';

const { waitForLoad } = (await import(
  path.join(skill, 'scripts/load-brake.mts')
)) as typeof import('../../../skills/delivery/deliver/scripts/load-brake.mts');

describe('waitForLoad', () => {
  it('waits while the load is above the limit and returns once it is below', async () => {
    const loads = [2, 1.8, 1.2];
    const waits: number[] = [];
    await waitForLoad({
      maxLoad: 1.5,
      read: () => loads.shift()!,
      onWait: (load) => waits.push(load),
      pollMs: 1,
    });
    expect(waits).toEqual([2, 1.8]);
    expect(loads).toEqual([]);
  });

  it('does not wait at the limit', async () => {
    const waits: number[] = [];
    await waitForLoad({ maxLoad: 1.5, read: () => 1.5, onWait: (l) => waits.push(l) });
    expect(waits).toEqual([]);
  });

  it('is off at 0', async () => {
    let reads = 0;
    await waitForLoad({ maxLoad: 0, read: () => (reads++, 99) });
    expect(reads).toBe(0);
  });

  it('ends the wait when the run is stopped', async () => {
    let stopped = false;
    await waitForLoad({
      maxLoad: 1,
      read: () => 5,
      onWait: () => (stopped = true),
      stopped: () => stopped,
      pollMs: 1,
    });
    expect(stopped).toBe(true);
  });
});
