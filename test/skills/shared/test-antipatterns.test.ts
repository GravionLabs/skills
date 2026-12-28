import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv/dist/2020';

const skillDir = path.resolve(__dirname, '../../../skills/shared/code-review');
const read = (p: string) => fs.readFileSync(path.join(skillDir, p), 'utf-8');
const schema = JSON.parse(read('schema/review.schema.json'));
const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);
const fixture = (name: string) =>
  JSON.parse(
    fs.readFileSync(path.resolve(__dirname, `../../../evals/code-review/${name}.json`), 'utf-8'),
  );

describe('test anti-pattern catalog', () => {
  const catalog = read('references/test-antipatterns.md');
  const section = (title: string) =>
    catalog.split(/^## /m).find((s) => s.startsWith(`${title}\n`)) ?? '';

  const groups = {
    'Cannot fail on revert': [
      'production code as oracle',
      'asserts nothing meaningful',
      'asserts only what the test supplied',
      'mock implements the behavior',
    ],
    'Low value': [
      'assembles production pieces',
      'same contract at several layers',
      'pins constants',
      'copies inventories',
      'asserts copy',
      'third-party behavior',
      'cases that do not differ',
      'reaches into private state',
      'counts work or asserts time',
      'waits on real time or network',
      'real thing for a plain rule',
      'production code only for tests',
    ],
  };

  it.each(Object.entries(groups))('the group %s lists its entries, each with a fix', (g, names) => {
    const entries = [...section(g).matchAll(/^- \*\*(.+?)\*\* — .+ → .+$/gm)].map((m) => m[1]);
    expect(entries).toEqual(names);
  });

  it('names its source and commit', () => {
    const source = ['stablyai/orca', '0d12fe625ba83e56e99d3cc59598a6e71f9385a9'];
    expect(source.filter((s) => !catalog.includes(s))).toEqual([]);
  });

  it('is loaded by one line of SKILL.md, which stays within 100 lines', () => {
    const lines = read('SKILL.md').split('\n');
    expect(lines.filter((l) => l.includes('references/test-antipatterns.md'))).toHaveLength(1);
    expect(lines.length).toBeLessThanOrEqual(100);
  });

  it('the entry on counting work names a reference of implementation that exists', () => {
    const entry = section('Low value')
      .split('\n')
      .find((l) => l.startsWith('- **counts work or asserts time**'));
    const [, skill, ref] = /`([a-z-]+)` `(references\/[a-z-]+\.md)`/.exec(entry ?? '') ?? [];
    expect([skill, ref]).toEqual(['implementation', 'references/performance-contracts.md']);
    expect(fs.existsSync(path.join(skillDir, '..', skill, ref))).toBe(true);
  });

  it('the eval case: a performance contract that names its incident gives no finding', () => {
    const fx = fixture('performance-contract');
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
    expect(fx.expected.notes).toEqual([]);
    expect(fx.diff).toMatch(/^\+\+\+ b\/\S+\.performance\.test\.ts$/m);
    expect(fx.diff).toMatch(/^\+\/\/ .*#\d+/m);
    expect(fx.diff).toMatch(/toHaveBeenCalledTimes\(\d+\)/);
  });

  it.each(['test-oracle', 'test-pinned-constant', 'test-rule-on-database', 'test-sound'])(
    'the eval case %s expects a valid review',
    (name) => {
      expect(validate(fixture(name).expected)).toBe(true);
    },
  );

  it('the eval case: a test using production code as oracle is blocking', () => {
    const fx = fixture('test-oracle');
    const [b, ...rest] = fx.expected.blocking;
    expect(rest).toEqual([]);
    expect(b.title.startsWith('test cannot fail')).toBe(true);
    expect(b.file).toBe('test/total.test.ts');
    expect(fx.diff).toContain(b.file);
  });

  it.each([
    ['test-pinned-constant', 'pins constants'],
    ['test-rule-on-database', 'real thing for a plain rule'],
  ])('the eval case %s is a note of the entry "%s"', (name, entry) => {
    const { expected } = fixture(name);
    expect(expected.blocking).toEqual([]);
    expect(expected.notes).toHaveLength(1);
    expect(expected.notes[0].startsWith(`low-value test: ${entry} — `)).toBe(true);
  });

  it('the eval case: a sound test gives no finding', () => {
    const { expected } = fixture('test-sound');
    expect(expected.blocking).toEqual([]);
    expect(expected.notes).toEqual([]);
  });
});
