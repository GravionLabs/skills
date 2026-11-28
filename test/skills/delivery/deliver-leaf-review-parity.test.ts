// #1225: a leaf review of `deliver.leafFlow` `step` follows the review settings of the loop (model, effort, harness,
// escalation) and writes the same note comment per round. Each scenario runs in both modes.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Outcome, fixture, loop, repo } from './deliver/run-loop';

fixture();

const ID = 231;
type Settings = { deliver?: object; models?: object };

/** Runs one PBI with a fix round through the loop with `settings` in the project config. */
async function inMode(leafFlow: 'legacy' | 'step', settings: Settings) {
  const config = path.join(repo, '.agents', 'config.json');
  mkdirSync(path.dirname(config), { recursive: true });
  const deliver = { ...settings.deliver, leafFlow };
  writeFileSync(config, JSON.stringify({ ...settings, deliver }));
  const title = `[PBI] feat: review parity ${ID}`;
  const body = 'Tier: standard';
  try {
    return await loop(
      {
        items: [{ id: ID, title, body }],
        repositories: {
          'fake/repo': { issues: [{ number: ID, title, labels: ['pbi'], body }] },
        },
        shared: true,
        risks: { [ID]: 'low' },
        verdicts: ['changes', 'approve'],
      },
      { args: ['--base', 'release/next'] },
    );
  } finally {
    rmSync(config, { force: true });
  }
}

/** The review sessions as both flows record them: legacy adds the usage of the stream, which the host does not. */
const reviewSessions = (out: Outcome) =>
  out.results
    .flatMap((r) => (r.sessions ?? []) as (Record<string, unknown> & { role?: string })[])
    .filter((s) => s.role === 'review')
    .map(({ model, tier, tierFrom, effort }) => ({ model, tier, tierFrom, effort }));
const notes = (out: Outcome) =>
  out.comments.filter((c) => c.marker.startsWith('<!-- deliver-review-summary'));

describe('the reviews of both leaf flows (#1225)', () => {
  it.each<[string, Settings, object]>([
    [
      'deliver.review.model and effort',
      { deliver: { review: { model: 'my-reviewer', effort: 'high' } } },
      { model: 'my-reviewer', effort: 'high' },
    ],
    [
      "a fixed tier with the implementer's model, escalated",
      { models: { roles: { review: 'standard' } } },
      { model: 'opus', tier: 'strong' },
    ],
  ])('%s: same review sessions and notes', async (_, settings, expected) => {
    const legacy = await inMode('legacy', settings);
    const step = await inMode('step', settings);
    expect(reviewSessions(step)).toHaveLength(2);
    for (const session of reviewSessions(step)) expect(session).toMatchObject(expected);
    expect(reviewSessions(step)).toEqual(reviewSessions(legacy));
    expect(notes(step).map((c) => c.marker)).toEqual([
      `<!-- deliver-review-summary: 1 changes abc123 -->`,
      `<!-- deliver-review-summary: 2 approve abc123 -->`,
    ]);
    expect(notes(step)).toEqual(notes(legacy));
  });
});
