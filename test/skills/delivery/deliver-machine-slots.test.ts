// The machine-wide pool of session slots (machine-slots.mts): lock files, stale locks, two processes.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const skill = path.resolve('skills/delivery/deliver');

const { MachineSlots, slotsDirectory } = (await import(
  path.join(skill, 'scripts/machine-slots.mts')
)) as typeof import('../../../skills/delivery/deliver/scripts/machine-slots.mts');

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'slots-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const locks = (dir: string) => readdirSync(dir).filter((n) => n.endsWith('.lock'));

describe('MachineSlots', () => {
  it('lives in the agent-events directory', () => {
    expect(slotsDirectory({ XDG_STATE_HOME: '/state' })).toBe(
      path.join('/state', 'agent-events', 'slots'),
    );
  });

  it('holds at most `limit` locks and waits, saying so once, for a free one', async () => {
    const dir = temp();
    const slots = new MachineSlots(dir, 2, { pollMs: 5 });
    const a = await slots.acquire();
    await slots.acquire();
    expect(locks(dir)).toHaveLength(2);
    let waited = 0;
    let got = false;
    const third = slots.acquire(() => waited++).then((free) => ((got = true), free));
    await vi.waitFor(() => expect(waited).toBe(1));
    expect(got).toBe(false);
    a();
    (await third)();
    expect(got).toBe(true);
  });

  it('takes over the lock of a dead process', async () => {
    const dir = temp();
    const dead = spawn(process.execPath, ['-e', '']);
    await new Promise((r) => dead.on('exit', r));
    writeFileSync(path.join(dir, 'slot-1.lock'), `${dead.pid}\nold\n`);
    const free = await new MachineSlots(dir, 1, { pollMs: 5 }).acquire();
    expect(locks(dir)).toEqual(['slot-1.lock']);
    free();
    expect(locks(dir)).toEqual([]);
  });

  it('does not take the lock of a living process; a stopped wait ends', async () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'slot-1.lock'), `${process.pid}\nmine\n`);
    expect(new MachineSlots(dir, 1).tryAcquire()).toBeUndefined();
    let stop = false;
    const waiting = new MachineSlots(dir, 1, { pollMs: 5 }).acquire(
      () => (stop = true),
      () => stop,
    );
    await expect(waiting).resolves.toBeTypeOf('function');
    expect(locks(dir)).toEqual(['slot-1.lock']);
  });

  it('keeps two processes within 2 slots together', async () => {
    const dir = temp();
    const module = path.join(skill, 'scripts/machine-slots.mts');
    const code = `
      const { MachineSlots } = await import(${JSON.stringify(module)});
      const { readdirSync } = await import('node:fs');
      const slots = new MachineSlots(${JSON.stringify(dir)}, 2, { pollMs: 5 });
      let peak = 0;
      for (let i = 0; i < 4; i++) {
        const free = await slots.acquire();
        peak = Math.max(peak, readdirSync(${JSON.stringify(dir)}).filter((n) => n.endsWith('.lock')).length);
        await new Promise((r) => setTimeout(r, 30));
        free();
      }
      console.log(peak);`;
    const run = () =>
      new Promise<number>((resolve, reject) => {
        let out = '';
        const child = spawn(process.execPath, ['--input-type=module', '-e', code]);
        child.stdout.on('data', (d) => (out += d));
        child.on('error', reject);
        child.on('exit', (c) => (c === 0 ? resolve(Number(out)) : reject(new Error(`exit ${c}`))));
      });
    const peaks = await Promise.all([run(), run()]);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(2);
    expect(Math.max(...peaks)).toBeGreaterThanOrEqual(1);
    expect(locks(dir)).toEqual([]);
  }, 12000);
});
