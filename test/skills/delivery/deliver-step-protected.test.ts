// deliver: an earlier pull request in conflict that changes a protected path (#1229). leafStep starts no session on
// protected paths and hands the pull request over at once (the repair session checks out its branch: the invariant of
// #1229); the repair of handed-over pull requests at the end of the run then gives it one repair session.
// Beside deliver-run-repository.test.ts, whose scenarios fill its time budget.
import { describe, expect, it } from 'vitest';
import { type RunEvent, limits } from '../../../skills/delivery/deliver/scripts/gates/limits.mts';
import { profileValidator } from '../../helpers/agent-events-profile';
import { type Outcome, type Scenario, fixture, loop } from './deliver/run-loop';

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

/** What the run leaves for the issue: the stage, the merges, the hand-over comments and the limit counts. */
const persisted = (out: Outcome) => ({
  stage: out.stages.filter((s) => s.id === ID).at(-1)?.stage ?? null,
  merges: out.merges,
  handovers: out.comments.filter((c) => c.marker.startsWith('<!-- deliver-handover')),
  fixRounds: limits({ events: out.events as RunEvent[], issue: ID, kind: 'fix', repo: 'fake/repo' })
    .evidence.count,
  updates: limits({
    events: out.events as RunEvent[],
    issue: ID,
    kind: 'update',
    repo: 'fake/repo',
  }).evidence.count,
});

describe('an earlier pull request in conflict that changes a protected path (#1229)', () => {
  it('gets one repair session, counted once, then is handed over', async () => {
    const step = await loop(scenario(), { args: ['--base', 'release/next'] });
    expect(step.status).toBe(3);
    const now = persisted(step);
    // the person is told twice: at the hand-over before any session, then after the repair (its reason as the repair
    // of handed-over pull requests writes it)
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
      fixRounds: 0,
      updates: 1,
    });
    // the one repair session; no review or implementer session starts on the protected paths
    expect(step.sessions).toHaveLength(1);
    expect(step.reviews).toEqual([]);
    expect(step.results.map((r) => [r.issue, r.outcome])).toEqual([[ID, 'aside']]);
    expect(step.results[0]!.reason).toBe(
      'conflict repaired, changes protected paths (.github/workflows/ci.yml), merge it yourself',
    );
    profile.expectRun(step.events as never);
  });
});
