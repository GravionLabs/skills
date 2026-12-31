import Ajv2020 from 'ajv/dist/2020';
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string): string => fs.readFileSync(path.join(root, p), 'utf8');
const impl = 'skills/shared/implementation';
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(
  JSON.parse(read(`${impl}/schema/config.schema.json`)),
);

describe('config schema: gate', () => {
  it.each([{ gate: 'pnpm check:changed' }, { gate: false }])('accepts %j', (cfg) => {
    expect(validate(cfg)).toBe(true);
  });
  it.each([{ gate: true }, { gate: '' }, { gate: 1 }, { gate: ['a'] }, { gate: {} }])(
    'rejects %j',
    (cfg) => {
      expect(validate(cfg)).toBe(false);
    },
  );
});

describe('gate convention', () => {
  it('names only templates that exist', () => {
    const named = read(`${impl}/references/gate.md`).match(/templates\/[\w.-]+/g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((f) => !fs.existsSync(path.join(root, impl, f)))).toEqual([]);
  });
  it('is documented in project-config.md', () => {
    expect(read('site/usage/project-config.md')).toContain('- `gate`:');
  });
});
