import Ajv2020 from 'ajv/dist/2020';
import * as fs from 'fs';
import * as path from 'path';

const schema = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../../../skills/shared/implementation/schema/config.schema.json'),
    'utf8',
  ),
);
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);

// Below `deliver` the loop reads `base` only; the keys of the old loop are no error (#1774).
describe('config schema: deliver', () => {
  it('knows base only', () => {
    expect(Object.keys(schema.properties.deliver.properties)).toEqual(['base']);
  });

  it.each([
    { base: 'main' },
    { base: 'main', parallel: 3, protectedPaths: ['.github/'], review: { model: 'opus' } },
    { requireReady: true, mergeProtected: true, harness: 'codex' },
  ])('accepts %j', (deliver) => {
    expect(validate({ deliver })).toBe(true);
  });

  it.each([{ base: '' }, { base: 1 }])('rejects %j', (deliver) => {
    expect(validate({ deliver })).toBe(false);
  });
});

describe('config schema: models', () => {
  it('accepts the keys of the old loop', () => {
    expect(
      validate({
        models: {
          roles: { review: 'risk', triage: 'fast' },
          reviewByRisk: { low: 'fast' },
          secondReview: { harness: 'claude', model: 'opus' },
        },
      }),
    ).toBe(true);
  });

  it('accepts tiers per harness and roles', () => {
    expect(
      validate({
        models: {
          tiers: { claude: { strong: 'claude-opus-5-5[1m]' }, copilot: { fast: 'x' } },
          roles: { implement: 'tier', review: 'strong' },
        },
      }),
    ).toBe(true);
  });

  it.each([
    { tiers: { codex: {} } },
    { tiers: { claude: { huge: 'x' } } },
    { tiers: { claude: { fast: 'two words' } } },
    { roles: { review: 'huge' } },
    { roles: { retro: 'risk' } },
    { effort: 'high' },
  ])('rejects %j', (models) => {
    expect(validate({ models })).toBe(false);
  });
});
