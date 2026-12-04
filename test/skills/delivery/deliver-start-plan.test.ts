// deliver: the start of a run prints the plan (what starts, what waits and why) before the first session (#1451).
import { describe, expect, it } from 'vitest';
import { fixture, loop } from './deliver/run-loop';

fixture();
const item = (id: number, blockedBy?: number[]) => ({
  id,
  title: `[PBI] feat: item ${id}`,
  ...(blockedBy && { blockedBy }),
});

describe('deliver-loop start plan', () => {
  it('names a blocked leaf and its blocker before the first session', async () => {
    const out = await loop({ items: [item(52, [51]), item(51)] }, { parallel: 1 });
    expect(out.status).toBe(0);
    const plan = out.log.indexOf('plan: 1 startable, 1 waiting');
    expect(plan).toBeGreaterThanOrEqual(0);
    const waiting = out.log
      .slice(plan)
      .split('\n')
      .find((l) => l.includes('#52 '))!;
    expect(waiting).toContain('51');
    expect(plan).toBeLessThan(out.log.indexOf('#51 start'));
  });

  it('prints the plan with --dry-run and starts nothing', async () => {
    const out = await loop({ items: [item(52, [51]), item(51)] }, { args: ['--dry-run'] });
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('#51 ready');
    expect(out.stdout).toMatch(/#52 .*51/);
    expect(out.sessions).toEqual([]);
  });
});
