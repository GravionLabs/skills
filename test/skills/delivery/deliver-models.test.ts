// deliver loop: the model and tier of each session (#1086): the PBI's `Tier:` line, the role, the flags.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  issueTier,
  sessionModels,
} from '../../../skills/delivery/deliver/scripts/session-models.mts';
import { type Scenario, fixture, loop, repo } from './deliver/run-loop';

fixture();

const item = (id: number, tier?: string) => ({
  id,
  title: '[PBI] feat: tiered',
  body: tier ? `## Overview\n\nSize: S\nTier: ${tier} — because\nTier: strong — second` : 'text',
});

describe('deliver loop: models (fake harness)', () => {
  const run = async (
    items: Scenario['items'],
    args: string[] = [],
    config?: object,
    legacy = args.includes('--model'),
  ) => {
    const dir = path.join(repo, '.agents');
    if (config) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
    }
    try {
      // pull requests at the highest level: the review model is the strong one
      const risks = Object.fromEntries(items.map(({ id }) => [id, 'high']));
      return await loop(
        { items, risks, projectConfig: { base: '{"deliver":{"mergeRisk":"high"}}' } },
        // `--model` and the warnings of the loop about its models belong to the old flow
        { args: legacy ? ['--merge-risk', 'high', ...args] : args, legacy },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('picks the implementer by the Tier line and another model for the review', async () => {
    const items = [item(401, 'fast'), item(402), item(403, 'strong')];
    // the lines about the models of each issue are the old flow's
    const out = await run(items, [], undefined, true);
    expect(out.status).toBe(0);
    expect(out.results.map((r) => r.sessions)).toMatchObject([
      [
        { model: 'haiku', tier: 'fast' },
        { role: 'review', model: 'opus', tier: 'strong', tierFrom: 'risk' },
      ],
      [
        { model: 'sonnet', tier: 'standard' },
        { role: 'review', model: 'opus', tier: 'strong', tierFrom: 'risk' },
      ],
      [
        { model: 'opus', tier: 'strong' },
        { role: 'review', model: 'opus', tier: 'strong', tierFrom: 'risk' },
      ],
    ]);
    expect(out.stdout).toMatch(
      /run \S+ in fake\/repo, models: implement by the issue's tier \(standard sonnet\), review by risk \(low sonnet, medium sonnet, high opus\), retro sonnet, results: /,
    );
    expect(out.stdout).toContain('#402 no Tier: line in the issue: implements with tier standard');
    expect(out.stdout).not.toContain('#401 no Tier');
    // a review picked by risk may run the implementer's model
    expect(out.stdout).not.toContain("review runs the implementer's model");
    expect(out.stdout).toContain('#403 review model opus (tier strong, from risk high)');
  });

  it('lets --model and deliver.review.model win', async () => {
    const out = await run([item(404, 'fast')], ['--model', 'my-model'], {
      deliver: { review: { model: 'my-reviewer' } },
    });
    expect(out.results[0]?.sessions).toMatchObject([
      { model: 'my-model', tier: 'fast' },
      { role: 'review', model: 'my-reviewer', tier: 'strong' },
    ]);
    expect(out.results[0]?.sessions?.[1]).not.toHaveProperty('tierFrom');
    expect(out.stdout).toContain('models: implement my-model, review my-reviewer');
  });

  it('gives the review the next stronger tier when both roles resolve to one model', async () => {
    const out = await run([item(405)], [], { models: { roles: { review: 'standard' } } });
    expect(out.results[0]?.sessions).toMatchObject([
      { model: 'sonnet', tier: 'standard' },
      { role: 'review', model: 'opus', tier: 'strong' },
    ]);
  });

  it('names a fixed review tier that runs the implementer model', async () => {
    const config = { models: { roles: { review: 'strong' } } };
    const out = await run([item(407, 'strong')], [], config, true);
    expect(out.results[0]?.sessions?.[1]).toEqual(
      expect.not.objectContaining({ tierFrom: expect.anything() }),
    );
    expect(out.stdout).toContain("#407 review runs the implementer's model (opus)");
    expect(out.stdout).toContain('review opus, retro sonnet');
  });

  it('refuses a wrong models setting before any session', async () => {
    const out = await run([item(406)], [], { models: { roles: { retro: 'huge' } } });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain('models: unknown tier');
    expect(out.sessions).toEqual([]);
  });
});

describe('session models', () => {
  const models = (extra: object = {}, config?: object) =>
    sessionModels({
      layers: config ? [{ source: 'repository', file: 'config.json', config }] : [],
      harness: 'claude',
      reviewHarness: 'claude',
      ...extra,
    });

  it.each([
    ['Tier: fast — small', 'fast'],
    ['text\r\nTier: Strong\r\n', 'strong'],
    ['Tier: interactive', undefined],
    ['no line, only the Tier: word in a sentence', undefined],
  ])('reads %j', (body, tier) => {
    expect(issueTier(body).tier).toBe(tier);
  });

  it('names an unknown tier and implements it with standard', () => {
    expect(models().implement('Tier: huge')).toEqual({
      model: 'sonnet',
      tier: 'standard',
      note: 'unknown tier "huge" in the issue: implements with tier standard',
    });
  });

  it('keeps a role that is mapped to a fixed tier, and the retro role', () => {
    const fixed = models({}, { models: { roles: { implement: 'strong', retro: 'fast' } } });
    expect(fixed.implement('Tier: fast').model).toBe('opus');
    expect(fixed.retro).toEqual({ model: 'haiku', tier: 'fast' });
    expect(models().retro).toEqual({ model: 'sonnet', tier: 'standard' });
  });

  it.each([
    ['low', 'sonnet'],
    ['medium', 'sonnet'],
    ['high', 'opus'],
    [undefined, 'opus'],
  ])('reviews risk %s with %s, also on the implementer model', (risk, model) => {
    const picked = models().review('Tier: standard', { risk, floor: () => undefined });
    expect(picked).toMatchObject({ model, tierFrom: 'risk' });
    expect(picked.note).toBeUndefined();
  });

  it('lets the floor win over the mapping, and treats an unread diff as the floor', () => {
    const fast = models({}, { models: { reviewByRisk: { low: 'fast' } } });
    expect(fast.review('', { risk: 'low', floor: () => undefined }).model).toBe('haiku');
    expect(fast.review('', { risk: 'low', floor: () => 'large' })).toEqual({
      model: 'opus',
      tier: 'strong',
      tierFrom: 'floor',
      floor: 'large',
    });
    expect(fast.review('', { risk: 'low' })).toMatchObject({ model: 'opus', tierFrom: 'floor' });
  });

  it.each(['fast', 'standard', 'strong', 'tier'])(
    'never reads the floor for the fixed review tier %s, nor with a review model',
    (review) => {
      const floor = () => {
        throw new Error('read');
      };
      const fixed = models({}, { models: { roles: { review } } });
      expect(fixed.review('', { risk: 'low', floor }).tierFrom).toBeUndefined();
      const named = models({ reviewModel: 'mine' });
      const picked = named.review('', { risk: 'low', floor });
      expect(picked.model).toBe('mine');
      expect(picked.tierFrom).toBeUndefined();
    },
  );

  it('compares models across harnesses by family, unknown names exactly', () => {
    const copilot = models({ reviewHarness: 'copilot' }, { models: { roles: { review: 'fast' } } });
    expect(copilot.review('Tier: fast').model).toBe('claude-sonnet-5.5');
    const own = models({ model: 'gpt-x' }, { models: { roles: { review: 'fast' } } });
    expect(own.review('')).toEqual({ model: 'haiku', tier: 'fast', note: undefined });
  });
});
