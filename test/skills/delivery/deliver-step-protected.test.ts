// deliver: an earlier pull request in conflict that changes a protected path, in both modes of `deliver.leafFlow`
// (#1229). The legacy flow repairs the conflict before any other session. leafStep starts no session on protected
// paths and hands the pull request over at once (the repair session checks out its branch: the invariant of #1229);
// the repair of handed-over pull requests at the end of the run then gives it the same one repair session.
// Beside deliver-run-repository.test.ts, whose parity scenarios fill its time budget.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LIMIT_KINDS,
  type RunEvent,
  limits,
} from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import { profileValidator } from '../../helpers/agent-events-profile';
import { type Outcome, type Scenario, fixture, loop, repo } from './deliver/run-loop';

fixture();
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);

const ID = 226;

const scenario = (): Scenario => {
  const title = `[PBI] feat: parity ${ID}`;
  return {
    items: [{ id: ID, title, labels: [] }],
    repositories: { 'fake/repo': { issues: [{ number: ID, title, labels: ['pbi'], body: '' }] } },
    shared: true,
    risks: { [ID]: 'low' },
    earlierPull: true,
    files: ['.github/workflows/ci.yml'],
    conflictHeads: ['abc123'],
    // the repair session pushes a head without the conflict
    plan: [{ push: 'cafe01' }],
  };
};

async function inMode(mode: 'legacy' | 'step'): Promise<Outcome> {
  const config = path.join(repo, '.agents', 'config.json');
  mkdirSync(path.dirname(config), { recursive: true });
  if (mode === 'step') writeFileSync(config, JSON.stringify({ deliver: { leafFlow: 'step' } }));
  try {
    return await loop(scenario(), { args: ['--base', 'release/next'] });
  } finally {
    rmSync(config, { force: true });
  }
}

/** What the run leaves for the issue: the stage, the merges, the hand-over comments and the limit counts. */
const persisted = (out: Outcome) => ({
  stage: out.stages.filter((s) => s.id === ID).at(-1)?.stage ?? null,
  merges: out.merges,
  handovers: out.comments.filter((c) => c.marker.startsWith('<!-- deliver-handover')),
  counts: Object.fromEntries(
    LIMIT_KINDS.filter((kind) => kind !== 'resume' && kind !== 'harness').map((kind) => [
      kind,
      limits({ events: out.events as RunEvent[], issue: ID, kind, repo: 'fake/repo' }).evidence
        .count,
    ]),
  ),
});

describe('an earlier pull request in conflict that changes a protected path (#1229)', () => {
  it('ends alike in both modes: one repair session, counted once, then handed over', async () => {
    const legacy = await inMode('legacy');
    const step = await inMode('step');
    expect(step.status).toBe(legacy.status);
    const [was, now] = [persisted(legacy), persisted(step)];
    expect({ ...now, handovers: [] }).toEqual({ ...was, handovers: [] });
    // the step flow tells the person twice: at its hand-over before any session, then after the repair (its reason
    // as the repair of handed-over pull requests writes it); the legacy flow once, after its repair
    expect(was.handovers.map((c) => c.marker)).toEqual([
      '<!-- deliver-handover: protected-paths cafe01 -->',
    ]);
    expect(now.handovers.map((c) => c.marker)).toEqual([
      '<!-- deliver-handover: protected-paths abc123 -->',
      '<!-- deliver-handover: protected-paths cafe01 -->',
    ]);
    expect(now.handovers[1]!.body).toContain(
      'Reason: `conflict repaired, changes protected paths (.github/workflows/ci.yml)',
    );
    expect(now).toMatchObject({
      stage: 'handover',
      merges: [],
      counts: { conflict: 1 },
    });
    for (const out of [legacy, step]) {
      // the one repair session; no review or implementer session starts on the protected paths
      expect(out.sessions).toHaveLength(1);
      expect(out.reviews).toEqual([]);
    }
    expect(step.results.map((r) => [r.issue, r.outcome, r.reason])).toEqual(
      legacy.results.map((r) => [r.issue, r.outcome, r.reason]),
    );
    expect(step.results[0]!.reason).toBe(
      'conflict repaired, changes protected paths (.github/workflows/ci.yml), merge it yourself',
    );
    profile.expectRun(step.events as never);
  });
});
