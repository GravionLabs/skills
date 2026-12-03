// `deliver-loop --objective <ref>`: an Objective with an open blocking Objective is refused (#1273).
import { describe, expect, it } from 'vitest';
import { fixture, loop, type Scenario } from './deliver/run-loop';

const noApp = { DELIVER_APP_ID: '', DELIVER_APP_KEY_FILE: '', DELIVER_APP_KEY_COMMAND: '' };

const objective = (number: number, extra: object = {}) => ({
  number,
  title: `[Objective] o${number}`,
  labels: ['objective'],
  body: '## Affected repos\n- x/app',
  subIssues: [number + 1],
  ...extra,
});

const scenario = (blockedBy: (number | string)[], state?: 'closed'): Scenario => ({
  items: [],
  repositories: {
    'x/app': {
      issues: [
        objective(1, { blockedBy }),
        { number: 2, title: '[Feature] f1', subIssues: [3] },
        { number: 3, title: '[PBI] p1', labels: ['pbi'] },
        // the blocking Objective of the same repository
        objective(10, { subIssues: [11], ...(state && { state }) }),
        { number: 11, title: '[Feature] f10', subIssues: [] },
        // a blocker that is no Objective
        { number: 20, title: '[PBI] plain', labels: ['pbi'] },
      ],
    },
    'x/lib': { issues: [objective(30, { subIssues: [] })] },
  },
});

describe('deliver-loop --objective with a blocked Objective', () => {
  fixture();

  it('refuses it with its blockers, exit 64, and starts nothing', async () => {
    const out = await loop(scenario([10, 'x/lib#30']), {
      args: ['--objective', 'x/app#1'],
      env: noApp,
    });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain('x/app#1 is blocked by x/app#10, x/lib#30');
    expect(out.stdout).not.toContain('Objective x/app#1 starts');
    expect(out.sessions).toEqual([]);
    expect(out.merges).toEqual([]);
  });

  it('prints the blockers and the plan with --dry-run, without the flag', async () => {
    const out = await loop(scenario([10]), {
      args: ['--objective', 'x/app#1', '--dry-run'],
      env: noApp,
    });
    expect(out.status, out.stderr).toBe(0);
    const text = out.stdout.trim().split('\n');
    expect(text[0]).toBe('objective: x/app#1 is blocked by x/app#10');
    expect(text[1]).toBe('Objective x/app#1 starts in: x/app');
  });

  it('runs it with --ignore-blockers and prints a warning with the blockers', async () => {
    const out = await loop(scenario([10]), {
      args: ['--objective', 'x/app#1', '--ignore-blockers', '--dry-run'],
      env: noApp,
    });
    expect(out.status, out.stderr).toBe(0);
    const text = out.stdout.trim().split('\n');
    expect(text[0]).toBe('warning: x/app#1 is blocked by x/app#10, run anyway');
    expect(text[1]).toBe('Objective x/app#1 starts in: x/app');
  });

  it('runs an Objective whose blockers are closed or no Objective as before', async () => {
    for (const s of [scenario([10], 'closed'), scenario([20])]) {
      const out = await loop(s, { args: ['--objective', 'x/app#1', '--dry-run'], env: noApp });
      expect(out.status, out.stderr).toBe(0);
      expect(out.stdout.trim().split('\n')[0]).toBe('Objective x/app#1 starts in: x/app');
    }
  });
});
