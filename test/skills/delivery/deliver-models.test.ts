// deliver loop: the model and tier of each session (#1086): the PBI's `Tier:` line, the role, the flags.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  fixRoundTier,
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
  const run = async (items: Scenario['items'], args: string[] = [], config?: object) => {
    const dir = path.join(repo, '.agents');
    if (config) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
    }
    try {
      // pull requests at the highest level: the review model is the strong one
      const risks = Object.fromEntries(items.map(({ id }) => [id, 'high']));
      return await loop({ items, risks }, { args });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('gives the review the next stronger tier when both roles resolve to one model', async () => {
    const out = await run([item(405)], [], { models: { roles: { review: 'standard' } } });
    expect(out.results[0]?.sessions).toMatchObject([
      { model: 'sonnet', tier: 'standard' },
      { role: 'review', model: 'opus', tier: 'strong' },
    ]);
  });

  it('refuses a wrong models setting before any session', async () => {
    const out = await run([item(406)], [], { models: { roles: { retro: 'huge' } } });
    expect(out.status).toBe(64);
    expect(out.stderr).toContain('models: unknown tier');
    expect(out.sessions).toEqual([]);
  });
});

describe('fixRoundTier (#1509)', () => {
  it('keeps the tier of the issue for rounds 1 and 2, goes up from round 3, never above strong', () => {
    expect([1, 2, 3, 4].map((n) => fixRoundTier('standard', n))).toEqual([
      'standard',
      'standard',
      'strong',
      'strong',
    ]);
    expect([1, 2, 3, 4].map((n) => fixRoundTier('fast', n))).toEqual([
      'fast',
      'fast',
      'standard',
      'strong',
    ]);
    expect([3, 4].map((n) => fixRoundTier('strong', n))).toEqual(['strong', 'strong']);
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
    ['low', 'haiku'],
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
