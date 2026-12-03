// The gate `objective-next`: the open Objectives of an owner with their states and the current one.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runGate } from '../../../skills/delivery/deliver/scripts/gates/result.mts';

const gate = path.resolve(
  __dirname,
  '../../../skills/delivery/deliver/scripts/gates/objective-next.mts',
);
const fake = path.resolve(__dirname, 'deliver/tracker/fake.mts');

type Issues = Record<string, unknown>[];
const objective = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `[Objective] o${number}`,
  labels: ['objective'],
  createdAt: `2026-01-0${number}T00:00:00Z`,
  ...extra,
});
const scenario = (repositories: Record<string, { issues: Issues } & Record<string, unknown>>) => ({
  items: [],
  repositories,
});

describe('objective-next', () => {
  let dir: string;
  let repo: string;
  let env: NodeJS.ProcessEnv;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'gate-next-'));
    repo = path.join(dir, 'repo');
    execFileSync('git', ['init', '--quiet', repo]);
    const trackers = path.join(dir, 'trackers');
    mkdirSync(trackers);
    writeFileSync(
      path.join(trackers, 'github.mts'),
      `export { create } from ${JSON.stringify(pathToFileURL(fake).href)};\n`,
    );
    env = { ...process.env, FAKE_DIR: dir, DELIVER_TRACKER_DIR: trackers };
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const run = (repositories: ReturnType<typeof scenario>['repositories'], args: string[]) => {
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify(scenario(repositories)));
    return runGate(gate, args, { cwd: repo, env });
  };
  const states = (evidence: Record<string, unknown>) =>
    Object.fromEntries(
      (evidence.objectives as { objective: string; state: string }[]).map((o) => [
        o.objective,
        o.state,
      ]),
    );

  it('names the head of a chain current and the others blocked with their blocker', async () => {
    const result = await run(
      {
        'x/app': {
          issues: [
            objective(1),
            objective(2, { blockedBy: [1] }),
            objective(3, { blockedBy: ['x/app#2'] }),
          ],
        },
      },
      ['--owner', 'x', '--repo', 'x/app'],
    );
    expect(result).toMatchObject({
      result: 'pass',
      reason: 'current Objective x/app#1: 1 ready of 3 open',
      evidence: {
        owner: 'x',
        current: { objective: 'x/app#1', state: 'ready' },
        unreadable: [],
        objectives: [
          { objective: 'x/app#1', state: 'ready' },
          { objective: 'x/app#2', state: 'blocked', blockedBy: ['x/app#1'] },
          { objective: 'x/app#3', state: 'blocked', blockedBy: ['x/app#2'] },
        ],
      },
    });
  });

  it('frees an Objective whose blocker is closed', async () => {
    const result = await run(
      {
        'x/app': { issues: [objective(1, { state: 'closed' }), objective(2, { blockedBy: [1] })] },
      },
      ['--owner', 'x'],
    );
    expect(result.evidence.current).toMatchObject({ objective: 'x/app#2', state: 'ready' });
  });

  const two = {
    'x/app': { issues: [objective(2)] },
    'x/lib': { issues: [objective(1)] },
  };

  it('prefers the Objective of --repo', async () => {
    const result = await run(two, ['--owner', 'x', '--repo', 'x/app']);
    expect(result.evidence.current).toMatchObject({ objective: 'x/app#2' });
  });

  it('takes the oldest ready Objective from a third repository', async () => {
    const result = await run(two, ['--owner', 'x', '--repo', 'x/other']);
    expect(result.evidence.current).toMatchObject({ objective: 'x/lib#1' });
  });

  it('takes the oldest when several are ready in --repo', async () => {
    const result = await run(
      { 'x/app': { issues: [objective(3), objective(2)] }, 'x/lib': { issues: [objective(1)] } },
      ['--owner', 'x', '--repo', 'x/app'],
    );
    expect(result.evidence.current).toMatchObject({ objective: 'x/lib#1' });
  });

  it('defaults the owner to the owner of --repo', async () => {
    const result = await run(
      { 'x/app': { issues: [objective(1)] }, 'y/app': { issues: [objective(1)] } },
      ['--repo', 'y/app'],
    );
    expect(states(result.evidence)).toEqual({ 'y/app#1': 'ready' });
  });

  it('holds back an Objective whose Requires line does not hold', async () => {
    const result = await run(
      {
        'x/app': {
          issues: [objective(1, { body: 'Requires: x/lib@M001 released' }), objective(2)],
        },
        'x/lib': { issues: [], milestones: [{ title: 'M001', closed: false }] },
      },
      ['--owner', 'x', '--repo', 'x/app'],
    );
    expect(result.evidence).toMatchObject({
      current: { objective: 'x/app#2' },
      objectives: [
        { objective: 'x/app#1', state: 'waiting', reason: 'upstream x/lib@M001 not released' },
        { objective: 'x/app#2', state: 'ready' },
      ],
    });
  });

  it('marks an Objective with only closed children done, never current', async () => {
    const result = await run(
      {
        'x/app': {
          issues: [
            objective(1, { subIssues: [5] }),
            { number: 5, title: '[Feature] f', state: 'closed' },
          ],
        },
      },
      ['--owner', 'x'],
    );
    expect(result).toMatchObject({
      result: 'fail',
      reason: 'no ready Objective of x: 1 open, 0 unreadable',
      evidence: { objectives: [{ objective: 'x/app#1', state: 'done' }] },
    });
    expect(result.evidence.current).toBeUndefined();
  });

  it('fails without an open Objective, with the exit code of a failed gate', async () => {
    const result = await run({ 'x/app': { issues: [] } }, ['--owner', 'x']);
    expect(result).toMatchObject({ result: 'fail', evidence: { objectives: [] } });
  });

  it('reports an Objective it cannot read and counts the others', async () => {
    const result = await run(
      {
        'x/priv': { issues: [objective(1)], unreadable: true },
        'x/app': { issues: [objective(2)] },
      },
      ['--owner', 'x'],
    );
    expect(result).toMatchObject({
      result: 'pass',
      evidence: {
        current: { objective: 'x/app#2' },
        unreadable: [{ objective: 'x/priv#1', reason: 'x/priv: HTTP 404' }],
      },
    });
    expect(states(result.evidence)).toEqual({ 'x/app#2': 'ready' });
  });

  it.each([
    ['a positional argument', ['x/app#1']],
    ['an unknown option', ['--nope']],
    ['an invalid repository', ['--repo', 'app']],
    ['an invalid owner', ['--owner', 'x/y']],
  ])('reports usage on %s', async (_name, args) => {
    await expect(run({ 'x/app': { issues: [] } }, args)).resolves.toMatchObject({
      result: 'usage',
    });
  });
});
