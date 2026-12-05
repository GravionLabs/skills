// #1225: a leaf review of the loop follows its review settings (model, effort, harness, escalation) and writes one note
// comment per round.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Outcome, fixture, loop, repo } from './deliver/run-loop';

fixture();

const ID = 231;
type Settings = { deliver?: object; models?: object };

/** Runs one PBI with a fix round through the loop with `settings` in the project config. */
async function withSettings(settings: Settings, scenario: object = {}) {
  const config = path.join(repo, '.agents', 'config.json');
  mkdirSync(path.dirname(config), { recursive: true });
  writeFileSync(config, JSON.stringify(settings));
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
        ...scenario,
      },
      { args: ['--base', 'release/next'] },
    );
  } finally {
    rmSync(config, { force: true });
  }
}

/** The review sessions as the loop records them. */
const reviewSessions = (out: Outcome) =>
  out.results
    .flatMap((r) => (r.sessions ?? []) as (Record<string, unknown> & { role?: string })[])
    .filter((s) => s.role === 'review')
    .map(({ model, tier, tierFrom, effort }) => ({ model, tier, tierFrom, effort }));
const notes = (out: Outcome) =>
  out.comments.filter((c) => c.marker.startsWith('<!-- deliver-review-summary'));

describe('the reviews of the leaf flow (#1225)', () => {
  it('pass the parent Feature file once, with the same text (#1287)', async () => {
    const scenario = {
      features: {
        [ID]: { title: '[Feature] parent', body: '## Acceptance Criteria\n- [ ] one' },
      },
    };
    const out = await withSettings({}, scenario);
    expect(out.reviews).toHaveLength(2);
    const files = out.reviews.map(({ prompt }) => {
      const flags = [...prompt.matchAll(/--feature-file (\S+)/g)];
      expect(flags).toHaveLength(1);
      const file = flags[0]![1]!;
      expect(path.basename(file)).toBe(`${ID}.feature.md`);
      return readFileSync(file, 'utf8');
    });
    expect(files[1]).toBe(files[0]);
    expect(files[0]).toContain('- [ ] one');
  });

  it.each<[string, Settings, object]>([
    [
      'deliver.review.model and effort',
      { deliver: { review: { model: 'my-reviewer', effort: 'high', issueNote: true } } },
      { model: 'my-reviewer', effort: 'high' },
    ],
    [
      "a fixed tier with the implementer's model, escalated",
      { models: { roles: { review: 'standard' } }, deliver: { review: { issueNote: true } } },
      { model: 'opus', tier: 'strong' },
    ],
  ])('%s: review sessions and notes', async (_, settings, expected) => {
    const step = await withSettings(settings);
    expect(reviewSessions(step)).toHaveLength(2);
    for (const session of reviewSessions(step)) expect(session).toMatchObject(expected);
    expect(notes(step).map((c) => c.marker)).toEqual([
      `<!-- deliver-review-summary: 1 changes abc123 -->`,
      `<!-- deliver-review-summary: 2 approve abc123 -->`,
    ]);
  });
});
