import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createFakeGh } from '../../helpers/fake-gh';
import { groupSkills } from '../../helpers/marketplace';
import { PwshWorker } from '../../helpers/pwsh-worker';
import { expectSkillHelp } from '../../helpers/skill-help';

const skillDir = path.resolve(__dirname, '../../../skills/github/prepare-issue');
const script = path.join(skillDir, 'scripts/New-PreparedIssue.ps1');
const kinds = ['docs', 'bug', 'risky', 'research', 'review'];
const template = (kind: string) =>
  fs.readFileSync(path.join(skillDir, `templates/${kind}.md`), 'utf8');

const values: Record<string, string> = {
  '<tier and reason>': 'standard, a known pattern',
  '<S or M>': 'S',
  '<low, medium or high>': 'low',
  '<paths, shared registration files included>': 'site/guide.md',
  '<amount>': '5',
  '<owner/repo>': 'o/app',
  '<commit id>': '0123abc',
};
const filled = (kind: string) => template(kind).replace(/<[^<>\n]+>/g, (p) => values[p] ?? 'text');
const title = (kind: string) =>
  kind === 'bug' ? '[Bug] fix: a symptom' : `[PBI] ${kind}: a thing`;

describe('prepare-issue', () => {
  let tmp: string;
  let worker: PwshWorker;
  let n = 0;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-issue-'));
    worker = new PwshWorker(script);
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  async function run(
    kind: string,
    body: string,
    opts: { title?: string; dryRun?: boolean; open?: unknown[]; labels?: string } = {},
  ) {
    const dir = path.join(tmp, `case-${++n}`);
    fs.mkdirSync(path.join(dir, 'skills/x'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skills/x/SKILL.md'), '');
    fs.writeFileSync(path.join(dir, 'body.md'), body);
    const gh = createFakeGh(
      dir,
      `(call) => {
        const [a, b] = call.args;
        if (a === 'issue' && b === 'list') return { rest: ${JSON.stringify(opts.open ?? [])} };
        if (a === 'label' && b === 'list') return { rest: ${JSON.stringify(opts.labels ?? 'ready')} };
        if (a === 'issue' && b === 'create') return { rest: 'https://github.com/o/r/issues/9' };
        return { rest: '' };
      }`,
    );
    const args = ['-Kind', kind, '-Title', opts.title ?? title(kind), '-BodyFile', 'body.md'];
    if (opts.dryRun) args.push('-DryRun');
    const r = await worker.run(args, { cwd: dir, env: gh.env() });
    return { ...r, calls: gh.calls().map((c) => c.args) };
  }

  it('is listed in the github group and follows the help convention', () => {
    expect(groupSkills('github')).toContain('prepare-issue');
    expectSkillHelp(skillDir);
  });

  it.each([
    ['research', ['Question', 'What is known', 'Sources', 'Form of the answer', 'Limit of cost']],
    [
      'review',
      [
        'Application',
        'Scope',
        'Checklists',
        'How it is started',
        'Severity scale',
        'Limit of cost',
      ],
    ],
  ])('has the sections of the %s template', async (kind, sections) => {
    for (const s of sections) {
      const r = await run(kind, filled(kind).replace(`## ${s}\n`, ''), { dryRun: true });
      expect(r.status).toBe(2);
      const missing = `## ${s}`;
      expect(r.stderr).toContain(missing);
    }
  });

  const areas = ['security', 'accessibility', 'performance', 'architecture'];
  const checklist = (area: string) =>
    fs.readFileSync(path.join(skillDir, `references/review-${area}.md`), 'utf8');

  it.each(areas)('has a short %s checklist that SKILL.md loads by name', (area) => {
    const text = checklist(area);
    expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(40);
    // a `## ` heading would cut the checklist off the section it is copied into
    expect(text.split('\n').filter((l) => /^##? /.test(l))).toEqual([]);
    for (const part of [/^Check,/m, /^- High:/m, /^- Medium:/m, /^- Low:/m, /^Needs a running/m]) {
      expect(part.test(text)).toBe(true);
    }
    const skill = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
    expect(skill.includes('references/review-<area>.md')).toBe(true);
    expect(skill.includes(`\`${area}\``)).toBe(true);
  });

  it('accepts a review issue that carries all checklists', async () => {
    const body = filled('review').replace(
      '## Checklists\n\ntext',
      `## Checklists\n\n${areas.map(checklist).join('\n')}`,
    );
    const r = await run('review', body, { dryRun: true });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it.each(kinds)('accepts a filled %s issue without calling gh on a dry run', async (kind) => {
    const r = await run(kind, filled(kind), { dryRun: true });
    expect(r.stderr).toBe('');
    expect(JSON.parse(r.stdout).labels).toEqual([kind === 'bug' ? 'bug' : 'pbi', `flow:${kind}`]);
    expect(r.calls).toEqual([]);
  });

  it.each([
    ['an unfilled template', 'research', template('research'), undefined, 'placeholder left'],
    [
      'no cost limit',
      'research',
      filled('research').replace('Cost limit: 5 USD', 'cheap'),
      undefined,
      'Cost limit',
    ],
    [
      'a cost limit of zero',
      'review',
      filled('review').replace('Cost limit: 5', 'Cost limit: 0'),
      undefined,
      'Cost limit',
    ],
    [
      'no commit',
      'review',
      filled('review').replace('Commit: 0123abc', 'main'),
      undefined,
      'Commit',
    ],
    ['no Tests line', 'risky', filled('risky').replace('Tests:', 'x'), undefined, 'Tests:'],
    ['a risky bug without reproduction', 'risky', filled('risky'), '[Bug] fix: x', 'Reproduction'],
    ['a bug titled as a PBI', 'bug', filled('bug'), '[PBI] fix: x', '[Bug]'],
    ['an empty body', 'docs', '', undefined, '## Risk'],
    [
      'docs that change an agent file',
      'docs',
      filled('docs').replace('site/guide.md', 'site/a.md, `.github/x.yml`'),
      undefined,
      'no flow:docs for .github/x.yml',
    ],
    [
      'docs that change a folder with a skill',
      'docs',
      filled('docs').replace('site/guide.md', 'skills/'),
      undefined,
      'no flow:docs for skills/',
    ],
  ])('refuses %s', async (_, kind, body, t, message) => {
    const r = await run(kind, body, { title: t });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(message);
    expect(r.calls).toEqual([]);
  });

  it('creates the missing labels and the issue with the level and kind labels only', async () => {
    const r = await run('research', filled('research'));
    expect(r.stderr).toBe('');
    expect(JSON.parse(r.stdout).url).toBe('https://github.com/o/r/issues/9');
    expect(r.calls.filter((a) => a[1] === 'create' && a[0] === 'label').map((a) => a[2])).toEqual([
      'pbi',
      'flow:research',
    ]);
    const create = r.calls.find((a) => a[0] === 'issue' && a[1] === 'create') ?? [];
    expect(create.filter((_, i) => create[i - 1] === '--label')).toEqual(['pbi', 'flow:research']);
  });

  it('creates no label that exists', async () => {
    const r = await run('bug', filled('bug'), { labels: 'bug\nflow:bug' });
    expect(r.status).toBe(0);
    expect(r.calls.filter((a) => a[0] === 'label' && a[1] === 'create')).toEqual([]);
  });

  it('refuses an open issue with the same title', async () => {
    const url = 'https://github.com/o/r/issues/3';
    const r = await run('bug', filled('bug'), { open: [{ title: title('bug'), url }] });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(url);
    expect(r.calls.filter((a) => a[1] === 'create')).toEqual([]);
  });
});
