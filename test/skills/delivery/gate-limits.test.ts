// The limits gate (#1166): counts the counted sessions of a run from its events, per kind, issue and run.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LIMITS,
  type RunEvent,
  limits,
  readRunEvents,
} from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';
import { profileValidator, type ProfileEvent } from '../../helpers/agent-events-profile.ts';
import { fixture, loop } from './deliver/run-loop.ts';

const GATE = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts/gates/limits.mts');
const RUN = '019ac000-0000-7000-8000-000000000001';

const counted = (task: string, kind: string, name: string, repo?: string): RunEvent => ({
  type: 'step.started',
  task,
  step: { name },
  deliver: { counted: kind, ...(repo && { repo }) },
});

// issue 7: four fix rounds and the second try of its implement step
// issue 8: nothing counted yet, only events of other kinds
const FIXTURE: RunEvent[] = [
  { type: 'run.started', profiles: ['deliver@2'] },
  { type: 'task.started', task: 'issue-7' },
  counted('issue-7', 'retry', 'implement'),
  counted('issue-7', 'fix', 'fix-1'),
  counted('issue-7', 'fix', 'fix-2'),
  counted('issue-7', 'fix', 'fix-3'),
  counted('issue-7', 'fix', 'fix-4'),
  { type: 'step.started', task: 'issue-8', step: { name: 'other' } },
  { type: 'deliver.sessions', deliver: { running: 1 } },
];

describe('limits', () => {
  it('knows two kinds and passes both while the count is below the limit', () => {
    expect(LIMITS).toEqual({ fix: 4, red: 2, update: 3, retry: 1 });
    expect(limits({ events: FIXTURE, issue: 8, kind: 'fix' })).toMatchObject({
      result: 'pass',
      evidence: { kind: 'fix', issue: 8, count: 0, limit: 4 },
    });
    expect(limits({ events: FIXTURE, issue: 8, kind: 'retry', step: 'implement' })).toMatchObject({
      result: 'pass',
      evidence: { kind: 'retry', issue: 8, step: 'implement', count: 0, limit: 1 },
    });
  });

  it('hands a fifth fix round to the owner with the needs-decision reason of the loop', () => {
    expect(limits({ events: FIXTURE, issue: 7, kind: 'fix' })).toEqual({
      result: 'owner',
      reason: 'needs-decision: review still asks for changes after 4 fix rounds',
      evidence: { kind: 'fix', issue: 7, count: 4, limit: 4 },
    });
    expect(limits({ events: FIXTURE.slice(0, 6), issue: 7, kind: 'fix' })).toMatchObject({
      result: 'pass',
      reason: 'fix 4 of 4 allowed',
    });
  });

  it('counts the second try per step: a third try goes to the owner', () => {
    expect(limits({ events: FIXTURE, issue: 7, kind: 'retry', step: 'implement' })).toEqual({
      result: 'owner',
      reason: 'no second try left: the step ran 2 times',
      evidence: { kind: 'retry', issue: 7, step: 'implement', count: 1, limit: 1 },
    });
    for (const step of ['review-1', 'fix-1'])
      expect(limits({ events: FIXTURE, issue: 7, kind: 'retry', step }).result).toBe('pass');
  });

  it('keeps no copy of the harness waits in the loop (#1227)', () => {
    const loop = readFileSync(
      path.resolve(__dirname, '../../../skills/delivery/deliver/scripts/run-repository.mts'),
      'utf8',
    );
    expect(loop).not.toMatch(/const HARNESS_WAITS_MINUTES\b/);
    expect(loop).toMatch(/HARNESS_WAITS_MINUTES,\n[\s\S]*?from '\.\/gates\/limits\.mts'/);
  });

  it('is usage for an unknown kind or issue, and for a retry without its step', () => {
    for (const kind of ['merge', 'review', 'conflict', 'timeout', 'harness', 'resume'])
      expect(limits({ events: FIXTURE, issue: 7, kind })).toMatchObject({
        result: 'usage',
        reason: expect.stringContaining('one of fix, red, update, retry'),
      });
    expect(limits({ events: FIXTURE, issue: 0, kind: 'fix' }).result).toBe('usage');
    expect(limits({ events: FIXTURE, issue: 7, kind: 'retry' }).result).toBe('usage');
  });

  it('scopes an Objective run to the repository of the task', () => {
    const objective = [
      counted('a/one:issue-7', 'retry', 'implement', 'a/one'),
      counted('a/two:issue-7', 'fix', 'fix-1', 'a/two'),
    ];
    const retry = { events: objective, issue: 7, kind: 'retry', step: 'implement' };
    expect(limits({ ...retry, repo: 'a/one' }).result).toBe('owner');
    expect(limits({ ...retry, repo: 'a/two' }).result).toBe('pass');
    expect(limits(retry).result).toBe('owner');
  });
});

describe('limits CLI', () => {
  let dir: string;
  const env = () => ({ ...process.env, AGENT_EVENTS_DIR: dir });

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'gate-limits-'));
    // an incomplete last line, as a writer leaves it mid-append, does not count
    writeFileSync(
      path.join(dir, `${RUN}.jsonl`),
      `${FIXTURE.map((e) => JSON.stringify(e)).join('\n')}\n{"type":"step.sta`,
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the events of the run file', () => {
    expect(readRunEvents(dir, RUN)).toHaveLength(FIXTURE.length);
    expect(readRunEvents(dir, 'missing')).toBeUndefined();
  });

  it('answers pass, owner and usage from the run file', async () => {
    await expect(runGate(GATE, [RUN, '8', 'fix'], { env: env() })).resolves.toMatchObject({
      result: 'pass',
    });
    await expect(runGate(GATE, [RUN, '7', 'fix'], { env: env() })).resolves.toMatchObject({
      result: 'owner',
      reason: 'needs-decision: review still asks for changes after 4 fix rounds',
    });
    await expect(
      runGate(GATE, [RUN, '7', 'retry', 'implement'], { env: env() }),
    ).resolves.toMatchObject({ result: 'owner', evidence: { step: 'implement', count: 1 } });
    for (const args of [
      [RUN, '7', 'retry'],
      [RUN, '7', 'fix', 'fix-1'],
    ])
      await expect(runGate(GATE, args, { env: env() })).resolves.toMatchObject({ result: 'usage' });
    await expect(runGate(GATE, [RUN, '7', 'merge'], { env: env() })).resolves.toMatchObject({
      result: 'usage',
    });
    // counting is scoped to the run: another run has no events of its own here
    await expect(
      runGate(GATE, ['019ac000-0000-7000-8000-000000000002', '7', 'fix'], { env: env() }),
    ).resolves.toMatchObject({ result: 'usage', reason: expect.stringContaining('no events') });
    await expect(runGate(GATE, [RUN, 'x7', 'fix'], { env: env() })).resolves.toMatchObject({
      result: 'usage',
    });
  });
});

describe('limits in the loop', () => {
  fixture();
  const profile = profileValidator(
    'deliver@2',
    'skills/delivery/deliver/schema/deliver-profile.schema.json',
  );

  it('writes one counted event per fix round before its session and stops at the limit', async () => {
    const out = await loop({
      items: [{ id: 51, title: '[PBI] feat: reviewed' }],
      verdicts: ['changes', 'changes', 'changes', 'changes', 'changes'],
    });
    expect(out.status).toBe(2);
    profile.expectRun(out.events as unknown as ProfileEvent[]);
    const events = out.events as unknown as RunEvent[];
    const fixes = events.filter(
      (e) => e.type === 'step.started' && (e.deliver as { counted?: string })?.counted === 'fix',
    );
    expect(fixes).toEqual([
      expect.objectContaining({
        task: 'issue-51',
        step: expect.objectContaining({ name: 'fix-1', n: 1 }),
        deliver: expect.objectContaining({ counted: 'fix' }),
      }),
      expect.objectContaining({ step: expect.objectContaining({ name: 'fix-2', n: 2 }) }),
      expect.objectContaining({ step: expect.objectContaining({ name: 'fix-3', n: 3 }) }),
      expect.objectContaining({ step: expect.objectContaining({ name: 'fix-4', n: 4 }) }),
    ]);
    // each one precedes the review round of its fix session
    const at = (pred: (e: RunEvent) => boolean) => events.findIndex(pred);
    const round = (n: number) =>
      at((e) => e.type === 'step.finished' && (e.step as { name?: string }).name === `review-${n}`);
    expect(at((e) => e === fixes[0])).toBeLessThan(round(2));
    expect(at((e) => e === fixes[1])).toBeLessThan(round(3));
    // the file of the run answers the same as the loop
    expect(limits({ events, issue: 51, kind: 'fix' }).result).toBe('owner');
  });
});
