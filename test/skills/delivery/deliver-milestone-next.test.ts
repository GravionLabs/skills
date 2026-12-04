import path from 'node:path';
import { describe, expect, it } from 'vitest';

const queue = await import(
  path.resolve(__dirname, '../../../skills/delivery/deliver/scripts/milestone-queue.mts')
);
const { openInOrder, runMilestones } =
  queue as typeof import('../../../skills/delivery/deliver/scripts/milestone-queue.mts');

const list = (...titles: string[]) => titles.map((title) => ({ title, closed: false }));

describe('--milestone next', () => {
  it('orders the open milestones numerically and drops closed ones and titles without a key', () => {
    expect(
      openInOrder([...list('M010 Late', 'M002', 'Backlog'), { title: 'M001', closed: true }]),
    ).toEqual(['M002', 'M010 Late']);
  });

  it('delivers two open milestones in one run, in milestone order', async () => {
    const ran: string[] = [];
    const result = await runMilestones({
      milestones: () => list('M002', 'M001'),
      hasWork: async () => true,
      run: async (title) => (ran.push(title), { exitCode: 0 }),
      log: () => {},
    });
    expect(ran).toEqual(['M001', 'M002']);
    expect(result).toEqual({ exitCode: 0, ran: ['M001', 'M002'] });
  });

  it('works the next milestone although every leaf of the first one waits', async () => {
    const ran: string[] = [];
    const result = await runMilestones({
      milestones: () => list('M001', 'M002'),
      hasWork: async () => true,
      run: async (title) => (ran.push(title), { exitCode: title === 'M001' ? 2 : 0 }),
      log: () => {},
    });
    expect(ran).toEqual(['M001', 'M002']);
    expect(result.exitCode).toBe(2);
  });

  it('skips a milestone without an open leaf and runs each milestone once', async () => {
    const ran: string[] = [];
    await runMilestones({
      milestones: () => list('M001', 'M002'),
      hasWork: async (title) => title === 'M002',
      run: async (title) => (ran.push(title), { exitCode: 0 }),
      log: () => {},
    });
    expect(ran).toEqual(['M002']);
  });

  it('stops after a stop request or a failed harness', async () => {
    const ran: string[] = [];
    const result = await runMilestones({
      milestones: () => list('M001', 'M002'),
      hasWork: async () => true,
      run: async (title) => (ran.push(title), { exitCode: 130 }),
      log: () => {},
    });
    expect(ran).toEqual(['M001']);
    expect(result.exitCode).toBe(130);
  });
});
