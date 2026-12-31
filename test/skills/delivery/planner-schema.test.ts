import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv/dist/2020';

const skillDir = path.resolve(__dirname, '../../../skills/delivery/planner');
const refs = path.join(skillDir, 'references');
const schema = JSON.parse(fs.readFileSync(path.join(skillDir, 'schema/plan.schema.json'), 'utf-8'));
const doc = fs.readFileSync(path.join(refs, 'plan-schema.md'), 'utf-8');
const example = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(doc)![1]);

const ajv = new Ajv({ allErrors: true });
const validateSchema = ajv.compile(schema);

/** Graph invariants JSON Schema cannot express. Returns error strings. */
function graphErrors(plan: any): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const it of plan.items) {
    if (ids.has(it.id)) errors.push(`duplicate id ${it.id}`);
    ids.add(it.id);
  }
  for (const it of plan.items) {
    for (const b of it.blocked_by) {
      if (typeof b === 'string' && !b.includes('#') && !ids.has(b))
        errors.push(`dangling ${b} in ${it.id}`);
      if (b === it.id) errors.push(`self reference ${it.id}`);
    }
  }
  for (const q of plan.questions) {
    if (!q.options.includes(q.recommended)) errors.push(`${q.id}: recommended not in options`);
    for (const b of q.blocks) if (!ids.has(b)) errors.push(`dangling ${b} in ${q.id}`);
  }
  const state = new Map<string, number>();
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    const it = plan.items.find((i: any) => i.id === id);
    for (const b of it?.blocked_by ?? []) {
      if (typeof b === 'string' && ids.has(b) && visit(b)) return true;
    }
    state.set(id, 2);
    return false;
  };
  if ([...ids].some(visit)) errors.push('cycle');
  const repos = [
    plan.parent_repo,
    ...plan.items.flatMap((it: any) => [
      it.repo,
      ...it.blocked_by.filter((b: any) => typeof b === 'string' && b.includes('#')),
      ...(it.requires ?? []),
    ]),
  ].filter(Boolean);
  if (new Set(repos.map((r: string) => r.split('/')[0])).size > 1) errors.push('owner differs');
  return errors;
}

const check = (plan: any) => [...(validateSchema(plan) ? [] : ['schema']), ...graphErrors(plan)];

const clone = () => structuredClone(example);
const item = (id: string, blocked_by: any[] = []) => ({ ...clone().items[0], id, blocked_by });

describe('plan.json schema', () => {
  it('accepts the example from plan-schema.md', () => {
    expect(check(example)).toEqual([]);
  });

  it('requires tier and rejects model', () => {
    const p = clone();
    expect(p.items[0].tier).toBe('standard');
    expect(p.items[0].model).toBeUndefined();
    p.items[0].model = 'sonnet';
    expect(check(p)).toContain('schema');
    const noTier = clone();
    delete noTier.items[0].tier;
    expect(check(noTier)).toContain('schema');
  });

  it.each(['fast', 'standard', 'strong'])('accepts tier %s', (tier) => {
    const p = clone();
    p.items[0].tier = tier;
    expect(check(p)).toEqual([]);
  });

  it.each(['haiku', 'sonnet', 'inherit', 'opus'])('rejects tier %s', (tier) => {
    const p = clone();
    p.items[0].tier = tier;
    expect(check(p)).toContain('schema');
  });

  it('rejects a dangling blocked_by id', () => {
    const p = clone();
    p.items[0].blocked_by = ['p9'];
    expect(check(p).join()).toContain('dangling p9');
  });

  it('rejects a cycle', () => {
    const p = clone();
    p.items = [item('p1', ['p2']), item('p2', ['p1'])];
    p.questions = [];
    expect(check(p)).toContain('cycle');
  });

  it('accepts integer blockers (existing issues)', () => {
    const p = clone();
    p.items[0].blocked_by = [42];
    expect(check(p)).toEqual([]);
  });

  it('rejects recommended not in options', () => {
    const p = clone();
    p.questions[0].recommended = 'other';
    expect(check(p)).toContain('q1: recommended not in options');
  });

  it('rejects fewer than 2 options', () => {
    const p = clone();
    p.questions[0].options = ['drop now'];
    p.questions[0].recommended = 'drop now';
    expect(check(p)).toContain('schema');
  });

  it('rejects duplicate ids', () => {
    const p = clone();
    p.items = [item('p1'), item('p1')];
    p.questions = [];
    expect(check(p)).toContain('duplicate id p1');
  });

  it('requires why on every question', () => {
    const p = clone();
    delete p.questions[0].why;
    expect(check(p)).toContain('schema');
  });

  it('rejects an issue field on an item', () => {
    const p = clone();
    p.items[0].issue = null;
    expect(check(p)).toContain('schema');
  });

  it('accepts empty blocks', () => {
    const p = clone();
    p.questions[0].blocks = [];
    expect(check(p)).toEqual([]);
  });

  it('is a JSON Schema of draft 2020-12', () => {
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
  });

  it('requires assumptions as a list of strings', () => {
    const p = clone();
    expect(p.assumptions.length).toBeGreaterThan(0);
    p.assumptions = [1];
    expect(check(p)).toContain('schema');
    delete p.assumptions;
    expect(check(p)).toContain('schema');
  });

  it('rejects level task (#890)', () => {
    const p = clone();
    p.level = 'task';
    expect(check(p)).toContain('schema');
  });

  it('accepts a PBI split into sibling PBIs and an empty plan for a PBI that fits (#890)', () => {
    const split = clone();
    split.input_type = 'pbi';
    split.parent_issue = 890;
    split.items = [item('p1'), item('p2', ['p1'])];
    split.questions = [];
    expect(check(split)).toEqual([]);
    const fits = { ...clone(), input_type: 'bug', items: [], questions: [] };
    expect(check(fits)).toEqual([]);
  });

  it('refuses an objective plan of level pbi', () => {
    const p = {
      ...clone(),
      input_type: 'objective',
      parent_repo: 'o/objectives',
      items: [{ ...item('p1'), repo: 'o/objectives' }],
      questions: [],
    };
    expect(check(p)).not.toEqual([]);
  });
});

describe('planner references', () => {
  it('has no publish.md and no grilling.md, and one file about questions', () => {
    expect(fs.existsSync(path.join(refs, 'publish.md'))).toBe(false);
    expect(fs.existsSync(path.join(refs, 'grilling.md'))).toBe(false);
    expect(fs.readdirSync(refs).filter((f) => /question/.test(f))).toEqual(['questions.md']);
  });
});

describe('objective plans across repositories (#541)', () => {
  const objective = () => ({
    ...clone(),
    parent_issue: 3,
    parent_repo: 'GravionLabs/skills',
    input_type: 'objective',
    level: 'feature',
    questions: [],
    items: [
      { ...item('p1'), title: 'CI event format v2', repo: 'GravionLabs/ci' },
      {
        ...item('p2', ['p1', 'GravionLabs/ci#12']),
        title: 'Panel reads event format v2',
        repo: 'GravionLabs/skills',
        requires: ['GravionLabs/ci@M004 rc', 'GravionLabs/ci@M003.1 released'],
      },
    ],
  });

  it('accepts an objective plan with repo, requires and a cross-repo blocker', () => {
    expect(check(objective())).toEqual([]);
  });

  it('keeps repo optional outside an objective plan', () => {
    const p = clone();
    p.items[0].repo = 'GravionLabs/ci';
    expect(check(p)).toEqual([]);
    expect(check(clone())).toEqual([]);
  });

  it.each([
    ['an item without repo', (p: any) => delete p.items[0].repo],
    ['no parent_repo', (p: any) => delete p.parent_repo],
    ['level pbi', (p: any) => (p.level = 'pbi')],
    ['a repo without owner', (p: any) => (p.items[0].repo = 'ci')],
    ['requires without state', (p: any) => (p.items[1].requires = ['GravionLabs/ci@M004'])],
    [
      'requires with an unknown state',
      (p: any) => (p.items[1].requires = ['GravionLabs/ci@M004 merged']),
    ],
    ['requires without milestone', (p: any) => (p.items[1].requires = ['GravionLabs/ci rc'])],
    ['requires with a legacy issue ref', (p: any) => (p.items[1].requires = ['GravionLabs/ci#12'])],
    [
      'a duplicate requires entry',
      (p: any) => (p.items[1].requires = ['GravionLabs/ci@M004 rc', 'GravionLabs/ci@M004 rc']),
    ],
    ['a blocker ref without number', (p: any) => (p.items[1].blocked_by = ['GravionLabs/ci#'])],
  ])('rejects %s', (_name, mutate) => {
    const p = objective();
    mutate(p);
    expect(check(p)).toContain('schema');
  });

  it.each([
    ['an item repo', (p: any) => (p.items[0].repo = 'other/ci')],
    ['a requires entry', (p: any) => (p.items[1].requires = ['other/ci@M004 rc'])],
    ['a cross-repo blocker', (p: any) => (p.items[1].blocked_by = ['other/ci#12'])],
  ])('rejects another owner in %s', (_name, mutate) => {
    const p = objective();
    mutate(p);
    expect(check(p)).toEqual(['owner differs']);
  });

  it('knows the input type objective', () => {
    expect(schema.properties.input_type.enum).toContain('objective');
  });
});

describe('behavior sections in PBI bodies (#955)', () => {
  const sections = ['## Current behavior', '## Desired behavior', '## Out of scope'];
  const root = path.resolve(__dirname, '../../..');

  it('the issue templates carry them', () => {
    for (const f of ['.github/ISSUE_TEMPLATE/pbi.md', '.github/ISSUE_TEMPLATE/bug_report.md']) {
      const headings = fs.readFileSync(path.join(root, f), 'utf-8').split('\n');
      expect(sections.filter((s) => !headings.includes(s))).toEqual([]);
    }
  });
});

describe('seam of an item and architecture of a Feature (#956, #2033)', () => {
  it('accepts items[].seam', () => {
    const plan = clone();
    plan.items[0].seam = 'discountFor(order)';
    expect(check(plan)).toEqual([]);
  });

  it('keeps an older plan without architecture valid', () => {
    const plan = clone();
    expect(plan.architecture).toEqual(expect.any(String));
    delete plan.architecture;
    expect(check(plan)).toEqual([]);
  });

  it.each([[''], [['The rules live in src/']], [null]])('rejects the architecture %j', (value) => {
    expect(check({ ...clone(), architecture: value })).toEqual(['schema']);
  });
});
