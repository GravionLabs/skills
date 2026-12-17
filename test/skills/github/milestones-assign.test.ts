import Ajv2020 from 'ajv/dist/2020';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createFakeGh } from '../../helpers/fake-gh';
import { PwshWorker } from '../../helpers/pwsh-worker';

const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'skills/github/github-milestone/scripts/Get-Milestones.ps1');

// #439: Get-Milestones.ps1 -Mode assign against a fake gh (GETs answer from FAKE_* env JSON, `gh issue edit` is recorded).
const handler = `(call) => {
  const env = (k, d) => JSON.parse(process.env[k] || d);
  const a = call.args;
  if (a[0] === 'issue' && a[1] === 'edit') return { rest: {} };
  if (a.includes('-X')) throw new Error('unexpected write: ' + a.join(' '));
  const p = a[1];
  const sub = /issues\\/(\\d+)\\/sub_issues/.exec(p);
  if (sub) return { rest: env('FAKE_SUBS', '{}')[sub[1]] || [] };
  const par = /issues\\/(\\d+)\\/parent$/.exec(p);
  if (par) {
    if (process.env.FAKE_PARENT_FAIL) throw new Error('HTTP 502 Bad Gateway');
    const i = env('FAKE_ISSUES', '{}')[par[1]];
    if (!i || !i.parent) throw new Error('gh: Not Found (HTTP 404)');
    return { rest: { number: i.parent } };
  }
  const m = /issues\\/(\\d+)$/.exec(p);
  if (m) {
    const i = env('FAKE_ISSUES', '{}')[m[1]];
    if (!i) throw new Error('404 Not Found');
    return { rest: { number: Number(m[1]), title: 'T' + m[1], repository_url: 'https://api.github.com/repos/o/r', labels: (i.labels || []).map((name) => ({ name })), milestone: i.milestone ? { title: i.milestone } : null, parent_issue_url: i.parent ? 'https://api.github.com/repos/o/r/issues/' + i.parent : undefined } };
  }
  if (p.includes('/milestones?')) return { rest: [env('FAKE_MILESTONES', '[]')] };
  throw new Error('unexpected path ' + p);
}`;

const ms = (number: number, title: string, state = 'open') => ({
  number,
  title,
  state,
  open_issues: 0,
  closed_issues: 0,
  due_on: null,
  html_url: `https://x/m/${number}`,
});

describe('Get-Milestones.ps1 -Mode assign', () => {
  let worker: PwshWorker;
  let tmp: string;
  let fake: ReturnType<typeof createFakeGh>;
  beforeAll(() => {
    worker = new PwshWorker(script);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'milestones-assign-'));
    fake = createFakeGh(tmp, handler);
  });
  afterAll(() => worker.close());

  const milestones = [ms(1, 'M003 Market'), ms(2, 'M004'), ms(3, 'M002 (1.0.0)', 'closed')];
  const assign = async (
    name: string,
    issues: string,
    issueData: Record<string, unknown>,
    subs: Record<string, unknown> = {},
    extra: string[] = [],
    envExtra: Record<string, string> = {},
  ) => {
    const before = fake.calls().length;
    const r = await worker.run(['-Mode', 'assign', '-Name', name, '-Issues', issues, ...extra], {
      cwd: tmp,
      env: {
        ...fake.env(),
        FAKE_MILESTONES: JSON.stringify(milestones),
        FAKE_ISSUES: JSON.stringify(issueData),
        FAKE_SUBS: JSON.stringify(subs),
        ...envExtra,
      },
    });
    const calls = fake.calls().slice(before);
    const writes = calls
      .filter((c) => c.args[0] === 'issue' && c.args[1] === 'edit')
      .map((c) => c.args.slice(0, 5));
    return {
      r,
      writes,
      posts: calls.filter((c) => c.args.includes('POST')),
      out: r.status === 0 ? JSON.parse(r.stdout) : null,
    };
  };
  const pbi = (milestone: string | null = null) => ({
    labels: ['pbi'],
    milestone,
  });
  const feature = (milestone: string | null = null) => ({
    labels: ['feature'],
    milestone,
  });

  it('sets M<n> (numeric lookup finds the padded title with topic) and reports previous', async () => {
    const { out, writes } = await assign('M3', '1,#2', {
      1: feature(),
      2: feature('M004'),
    });
    expect(out.milestone).toMatchObject({ number: 1, title: 'M003 Market' });
    expect(out.assigned).toEqual([
      { number: 1, previous: null, milestone: 'M003 Market', status: 'set' },
      { number: 2, previous: 'M004', milestone: 'M003 Market', status: 'set' },
    ]);
    expect(writes).toEqual([
      ['issue', 'edit', '1', '--milestone', 'M003 Market'],
      ['issue', 'edit', '2', '--milestone', 'M003 Market'],
    ]);
  });

  it('a re-run changes nothing (unchanged)', async () => {
    const { out, writes } = await assign('M003', '1', {
      1: feature('M003 Market'),
    });
    expect(out.assigned).toEqual([
      {
        number: 1,
        previous: 'M003 Market',
        milestone: 'M003 Market',
        status: 'unchanged',
      },
    ]);
    expect(writes).toEqual([]);
  });

  it('-DryRun prints the result and writes nothing', async () => {
    const { out, writes } = await assign('M3', '1', { 1: feature() }, {}, ['-DryRun']);
    expect(out.dryRun).toBe(true);
    expect(out.assigned[0].status).toBe('set');
    expect(writes).toEqual([]);
  });

  it('-DryRun plans against a missing milestone and still applies the Epic rule', async () => {
    const ok = await assign('M9', '1', { 1: feature() }, {}, ['-DryRun']);
    expect(ok.r.status).toBe(0);
    expect(ok.out.assigned[0].status).toBe('set');
    expect(ok.writes).toEqual([]);
    expect(ok.posts).toEqual([]);
    const epic = await assign('M9', '2', { 2: { labels: ['epic'] } }, {}, ['-DryRun']);
    expect(epic.r.status).toBe(1);
    expect(epic.r.stderr).toContain('Epic never has a milestone');
  });

  it('-DryRun against a missing milestone validates against the schema (number null, state missing)', async () => {
    const { r, out } = await assign('M9', '1', { 1: feature() }, {}, ['-DryRun']);
    expect(r.status).toBe(0);
    expect(out.milestone).toEqual({
      number: null,
      title: 'M9',
      state: 'missing',
      url: null,
    });
    const schema = JSON.parse(
      fs.readFileSync(
        path.join(root, 'skills/github/github-milestone/schema/milestones.schema.json'),
        'utf8',
      ),
    );
    const ajv = new Ajv2020({ strict: false });
    expect(ajv.validate(schema, out)).toBe(true);
  });

  it.each([
    ['an unknown milestone (not created, hint create)', 'M9', /not found; create it first/],
    ['a closed milestone', 'M2', /closed/],
    ['an invalid name', 'Next', /invalid milestone name/],
  ])('%s: exit 1, nothing written', async (_c, name, msg) => {
    const { r, writes, posts } = await assign(name, '1', { 1: feature() });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(msg);
    expect(writes).toEqual([]);
    expect(posts).toEqual([]);
  });

  it('an unknown issue: exit 1, nothing written, also for the issues before it', async () => {
    const { r, writes } = await assign('M3', '1,7', { 1: feature() });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('#7 not found');
    expect(writes).toEqual([]);
  });

  it('refuses an Epic, nothing written', async () => {
    const { r, writes } = await assign('M3', '1,2', {
      1: feature(),
      2: { labels: ['epic'] },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Epic never has a milestone');
    expect(writes).toEqual([]);
  });

  it('refuses an Objective, nothing written', async () => {
    const { r, writes } = await assign('M3', '1,2', {
      1: feature(),
      2: { labels: ['objective'] },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Objective never has a milestone');
    expect(writes).toEqual([]);
  });

  it('none clears an Epic', async () => {
    const { out } = await assign('none', '2', {
      2: { labels: ['epic'], milestone: 'M004' },
    });
    expect(out.milestone).toBeNull();
    expect(out.assigned).toEqual([{ number: 2, previous: 'M004', milestone: null, status: 'set' }]);
  });

  describe('Feature', () => {
    it('is set without looking at its PBIs (open ones elsewhere or without milestone)', async () => {
      const before = fake.calls().length;
      const { r, out, writes } = await assign(
        'M3',
        '5',
        { 5: { labels: ['feature'] } },
        {
          5: [
            { number: 6, state: 'open', milestone: null },
            { number: 7, state: 'open', milestone: { title: 'M004' } },
          ],
        },
      );
      expect(r.status).toBe(0);
      expect(out.assigned[0].status).toBe('set');
      expect(writes).toHaveLength(1);
      expect(
        fake
          .calls()
          .slice(before)
          .some((c) => c.args.join(' ').includes('sub_issues')),
      ).toBe(false);
    });
  });

  describe('PBI and Bug (ADR 0010)', () => {
    it.each([
      ['pbi', 'PBI'],
      ['bug', 'Bug'],
    ])('sets a %s without a parent issue and reports set, also on -DryRun', async (label) => {
      const { out, writes } = await assign('M3', '1', {
        1: { labels: [label] },
      });
      expect(out.assigned).toEqual([
        {
          number: 1,
          previous: null,
          milestone: 'M003 Market',
          status: 'set',
        },
      ]);
      expect(writes).toEqual([['issue', 'edit', '1', '--milestone', 'M003 Market']]);
      const dry = await assign('M3', '1', { 1: { labels: [label] } }, {}, ['-DryRun']);
      expect(dry.out.assigned[0].status).toBe('set');
      expect(dry.writes).toEqual([]);
    });

    it.each([
      ['pbi', 'PBI'],
      ['bug', 'Bug'],
    ])(
      'refuses a %s with a parent issue, also on -DryRun: nothing written',
      async (label, level) => {
        for (const extra of [[], ['-DryRun']]) {
          const { r, writes } = await assign(
            'M3',
            '5,1',
            { 5: { labels: ['feature'] }, 1: { labels: [label], parent: 5 } },
            {},
            extra,
          );
          expect(r.status).toBe(1);
          expect(r.stderr).toContain(`#1 is a ${level} with a parent issue`);
          expect(writes).toEqual([]);
        }
      },
    );

    it('a failing parent read exits 1 and changes nothing, also for the issues before it', async () => {
      const { r, writes } = await assign(
        'M3',
        '5,1',
        { 5: { labels: ['pbi'] }, 1: { labels: ['pbi'] } },
        {},
        [],
        { FAKE_PARENT_FAIL: '1' },
      );
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('reading the parent of #5 failed');
      expect(writes).toEqual([]);
    });

    it('sets a release-test', async () => {
      const { out, writes } = await assign('M3', '1', {
        1: { labels: ['pbi', 'release-test'] },
      });
      expect(out.assigned[0].status).toBe('set');
      expect(writes).toHaveLength(1);
    });

    it('-Force sets them and reports forced, unchanged ones stay unchanged; schema valid', async () => {
      const { out, writes } = await assign(
        'M3',
        '1,2,5',
        {
          1: { ...pbi(), parent: 5 },
          2: { ...pbi('M003 Market'), parent: 5 },
          5: { labels: ['feature'] },
        },
        {},
        ['-Force'],
      );
      expect(out.assigned.map((x: { status: string }) => x.status)).toEqual([
        'forced',
        'unchanged',
        'set',
      ]);
      expect(writes.map((w) => w[2])).toEqual(['1', '5']);
      const schema = JSON.parse(
        fs.readFileSync(
          path.join(root, 'skills/github/github-milestone/schema/milestones.schema.json'),
          'utf8',
        ),
      );
      expect(new Ajv2020({ strict: false }).validate(schema, out)).toBe(true);
    });

    it('-Force does not override the Epic rule', async () => {
      const { r, writes } = await assign('M3', '2', { 2: { labels: ['epic'] } }, {}, ['-Force']);
      expect(r.status).toBe(1);
      expect(writes).toEqual([]);
    });
  });

  describe('none', () => {
    it('clears every level with --remove-milestone', async () => {
      const before = fake.calls().length;
      const levels = ['pbi', 'bug', 'feature', 'epic'];
      const { out } = await assign(
        'none',
        '1,2,3,4',
        Object.fromEntries(
          levels.map((l, k) => [k + 1, { labels: [l], milestone: 'M003 Market' }]),
        ),
      );
      expect(out.assigned.map((x: { status: string }) => x.status)).toEqual(
        levels.map(() => 'set'),
      );
      expect(out).not.toHaveProperty('warnings');
      const edits = fake
        .calls()
        .slice(before)
        .filter((c) => c.args[1] === 'edit')
        .map((c) => c.args.slice(2, 4));
      expect(edits).toEqual(['1', '2', '3', '4'].map((n) => [n, '--remove-milestone']));
    });

    it('an already cleared issue is unchanged', async () => {
      const { out, writes } = await assign('none', '1', { 1: pbi() });
      expect(out.assigned[0].status).toBe('unchanged');
      expect(writes).toEqual([]);
    });
  });
});
