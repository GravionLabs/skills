import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv/dist/2020';

const skillDir = path.resolve(__dirname, '../../../skills/shared/code-review');
const read = (p: string) => fs.readFileSync(path.join(skillDir, p), 'utf-8');
const schema = JSON.parse(read('schema/review.schema.json'));
const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);

const finding = { file: 'src/a.ts', line: 3, title: 'null deref', why: 'criterion 1' };

describe('review.schema.json', () => {
  it('accepts the example of reviewer-contract.md', () => {
    const json = read('references/reviewer-contract.md').match(/```json\n([\s\S]*?)```/)![1];
    expect(validate(JSON.parse(json))).toBe(true);
  });

  it('accepts an empty review', () => {
    expect(validate({ blocking: [], notes: [] })).toBe(true);
  });

  it.each([
    ['missing notes', { blocking: [] }],
    ['extra property', { blocking: [], notes: [], score: 1 }],
    ['finding without why', { blocking: [{ ...finding, why: undefined }], notes: [] }],
    ['line 0', { blocking: [{ ...finding, line: 0 }], notes: [] }],
    ['extra finding property', { blocking: [{ ...finding, severity: 'high' }], notes: [] }],
    ['empty note', { blocking: [], notes: [''] }],
  ])('rejects %s', (_n, v) => {
    expect(validate(JSON.parse(JSON.stringify(v)))).toBe(false);
  });
});

describe('evidence of a blocking item', () => {
  const ref = read('references/reviewer-contract.md');
  const levels = ['stated', 'cited', 'reasoned', 'ran', 'reproduced'];

  it.each(levels)('accepts a blocking item with evidence %s', (evidence) => {
    expect(validate({ blocking: [{ ...finding, evidence }], notes: [] })).toBe(true);
  });

  it('accepts a blocking item without evidence (old results)', () => {
    expect(validate({ blocking: [finding], notes: [] })).toBe(true);
  });

  it.each(['proven', 'Cited', '', 'confirmed'])('rejects evidence %j', (evidence) => {
    expect(validate({ blocking: [{ ...finding, evidence }], notes: [] })).toBe(false);
  });

  it('the schema enum holds the five levels in ladder order', () => {
    const items = schema.properties.blocking.items;
    expect(items.properties.evidence.enum).toEqual(levels);
    expect(items.required.includes('evidence')).toBe(false);
  });

  it('the contract has an Evidence section', () => {
    const headings = [...ref.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings.includes('Evidence')).toBe(true);
  });
});

describe('code-review skill', () => {
  const skill = read('SKILL.md');
  const ref = read('references/reviewer-contract.md');

  it('has the sections its references name and stays within 100 lines', () => {
    expect(skill.match(/^## .+$/gm)).toEqual(
      expect.arrayContaining(['## Steps', '## Blocking', '## Spec', '## Output']),
    );
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('names only files that exist, in the skill and in its contract', () => {
    for (const text of [skill, ref]) {
      const named = text.match(/(?<!\/)(references|schema|scripts)\/[\w./-]+\.\w+/g) ?? [];
      expect(named.length).toBeGreaterThan(0);
      // a reference of another skill is checked below
      const own = named.filter((f) => !text.includes(`\` \`${f}`));
      expect(own.filter((f) => !fs.existsSync(path.join(skillDir, f)))).toEqual([]);
    }
  });

  it('names only references of other skills that exist', () => {
    const files = [
      'SKILL.md',
      ...fs.readdirSync(path.join(skillDir, 'references')).map((f) => `references/${f}`),
    ];
    const pointers = files.flatMap((f) => [
      ...read(f).matchAll(/`([a-z-]+)` `(references\/[\w-]+\.md)`/g),
    ]);
    expect(pointers.length).toBeGreaterThan(0);
    const missing = pointers
      .map(([, other, file]) => `${other}/${file}`)
      .filter((p) => !fs.existsSync(path.join(skillDir, '..', p)));
    expect(missing).toEqual([]);
  });

  it('every property of the schema has a description', () => {
    const { blocking, notes, spec } = schema.properties;
    const all = [
      blocking,
      notes,
      spec,
      ...Object.values(blocking.items.properties),
      ...Object.values(spec.items.properties),
    ] as { description?: string }[];
    expect(all.filter((p) => !p.description)).toEqual([]);
  });
});

describe('rule proposal', () => {
  it('keeps the reviewer result schema to blocking, notes and the optional spec', () => {
    expect(Object.keys(schema.properties).sort()).toEqual(['blocking', 'notes', 'spec']);
  });
});

describe('UX review of a UI diff', () => {
  it('the eval case for a UI diff exists', () => {
    const evals = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../evals/skill-triggers.json'), 'utf-8'),
    );
    const cr = evals.find((e: { skill: string }) => e.skill === 'code-review');
    expect(cr.shouldTrigger.some((q: string) => /component\.ts/.test(q))).toBe(true);
  });
});

describe('spec section', () => {
  const item = {
    kind: 'unrequested',
    criterion: 'none',
    file: 'src/a.ts',
    detail: 'adds a retry nobody asked for',
  };

  it('keeps old results without spec valid and requires no spec', () => {
    expect(schema.required).toEqual(['blocking', 'notes']);
    expect(validate({ blocking: [], notes: [] })).toBe(true);
  });

  it.each(['missing', 'unrequested', 'wrong'])('accepts a %s item', (kind) => {
    expect(validate({ blocking: [], notes: [], spec: [{ ...item, kind }] })).toBe(true);
  });

  it.each([
    ['other kind', { ...item, kind: 'extra' }],
    ['no criterion', { ...item, criterion: undefined }],
    ['no detail', { ...item, detail: '' }],
    ['extra property', { ...item, line: 1 }],
  ])('rejects %s', (_n, v) => {
    expect(validate({ blocking: [], notes: [], spec: [JSON.parse(JSON.stringify(v))] })).toBe(
      false,
    );
  });

  it('the eval case: a diff with an unrequested change is reported as unrequested', () => {
    const fx = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../evals/code-review/unrequested.json'),
        'utf-8',
      ),
    );
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
    const [s] = fx.expected.spec;
    expect(s.kind).toBe('unrequested');
    expect(fx.diff).toContain(s.file);
    expect(fx.expected.notes.length).toBeGreaterThan(0);
  });

  it('the eval case: a blocking item carries its evidence level', () => {
    const fx = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../evals/code-review/blocking-evidence.json'),
        'utf-8',
      ),
    );
    expect(validate(fx.expected)).toBe(true);
    const [b] = fx.expected.blocking;
    expect(['stated', 'cited', 'reasoned', 'ran', 'reproduced']).toContain(b.evidence);
    expect(b.evidence).toBe('reasoned');
    expect(fx.diff).toContain(b.file);
  });

  it('the eval case: a deviation the diff adds itself is a note', () => {
    const fx = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../evals/code-review/self-exempting-deviation.json'),
        'utf-8',
      ),
    );
    expect(validate(fx.expected)).toBe(true);
    expect(fx.expected.blocking).toEqual([]);
    expect(fx.expected.notes).toHaveLength(1);
  });

  describe('smell baseline', () => {
    it('the eval case: duplicated logic is a note, not blocking', () => {
      const fx = JSON.parse(
        fs.readFileSync(
          path.resolve(__dirname, '../../../evals/code-review/duplicated-code.json'),
          'utf-8',
        ),
      );
      expect(validate(fx.expected)).toBe(true);
      expect(fx.expected.blocking).toEqual([]);
      expect(fx.expected.notes[0]).toMatch(/^possible Duplicated Code/);
    });
  });
});
