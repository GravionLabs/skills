import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(root, 'skills/shared/agents-md/scripts/check-agents-md.mts');

const run = (cwd: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [SCRIPT, cwd, ...args], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout, err: r.stderr };
};

describe('check-agents-md.mts', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-md-'));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const repo = (name: string, files: Record<string, string>): string => {
    const dir = path.join(tmp, name);
    for (const [rel, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), content);
    }
    return dir;
  };
  const REFS = 'docs/agents-md-refs';

  it('a root file and a file in a folder within their limits pass', () => {
    const dir = repo('ok', { 'AGENTS.md': '# P\n', 'tests/AGENTS.md': 'x'.repeat(2000) });
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(r.out).toBe('AGENTS.md: 4 / 8000\ntests/AGENTS.md: 2000 / 2000\n');
  });

  it('a root file over the budget exits 1 and names path and size; --budget overrides', () => {
    const dir = repo('over', { 'AGENTS.md': 'x'.repeat(8001) });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toContain('AGENTS.md: 8001 / 8000');
    expect(run(dir, '--budget', '9000').status).toBe(0);
  });

  it('a file in a folder over 2,000 characters fails, also with a higher --budget', () => {
    const dir = repo('nested', { 'AGENTS.md': '# P\n', 'packages/a/AGENTS.md': 'x'.repeat(2001) });
    const r = run(dir, '--budget', '9000', '--json');
    expect(r.status).toBe(1);
    const report = JSON.parse(r.out);
    expect(report.problems).toMatchObject([{ kind: 'over-budget', file: 'packages/a/AGENTS.md' }]);
    expect(report.files).toContainEqual({
      path: 'packages/a/AGENTS.md',
      characters: 2001,
      budget: 2000,
      overBudget: true,
    });
  });

  it('counts no fixture, template, skill, dependency, dot folder or excluded folder', () => {
    const big = 'x'.repeat(9000);
    const dir = repo('skipped', {
      'AGENTS.md': '# P\n',
      'skills/AGENTS.md': '# Skills\n',
      'skills/g/s/SKILL.md': '---\nname: s\n---\n',
      'skills/g/s/AGENTS.md': big,
      'skills/g/s/assets/AGENTS.md': big,
      'test/fixtures/a/AGENTS.md': big,
      'internal/testdata/AGENTS.md': big,
      'templates/AGENTS.md': big,
      'node_modules/p/AGENTS.md': big,
      '.wt/AGENTS.md': big,
      'evals/case/skeleton/AGENTS.md': big,
    });
    expect(run(dir).status).toBe(1);
    const r = run(dir, '--exclude', 'evals/', '--json');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.out).files.map((f: { path: string }) => f.path)).toEqual([
      'AGENTS.md',
      'skills/AGENTS.md',
    ]);
  });

  it('fails while a folder of reference files exists, at the root or in a package', () => {
    const dir = repo('refs', {
      'AGENTS.md': '# P\n',
      [`${REFS}/release.md`]: '# Release\n',
      [`pkg/${REFS}/build.md`]: '# Build\n',
    });
    const r = run(dir, '--json');
    expect(r.status).toBe(1);
    const kinds = JSON.parse(r.out).problems.map(
      (p: { kind: string; file: string }) => `${p.kind} ${p.file}`,
    );
    expect(kinds.sort()).toEqual([`reference-files ${REFS}`, `reference-files pkg/${REFS}`]);
    expect(run(dir).out).toContain(`then delete ${REFS}`);
    fs.rmSync(path.join(dir, REFS), { recursive: true });
    fs.rmSync(path.join(dir, 'pkg/docs'), { recursive: true });
    expect(run(dir).status).toBe(0);
  });

  const hinted = (dir: string): string[] =>
    JSON.parse(run(dir, '--json').out).hints.map(
      (h: { file: string; line: number }) => `${h.file}:${h.line}`,
    );

  it('hints at the state of work in a table row, with line and advice, and still exits 0', () => {
    const dir = repo('row', {
      'AGENTS.md': '| Package | Content |\n| --- | --- |\n| `apps/gateway` | no code yet |\n',
    });
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/^hint AGENTS\.md:3: "no code yet" .+delete the statement/m);
  });

  it('hints at sentences in the root file and in a file of a folder', () => {
    const dir = repo('sentence', {
      'AGENTS.md': '# P\n\nModel and format So Far.\n',
      'pkg/AGENTS.md': 'Export is not yet built.\n',
    });
    expect(hinted(dir)).toEqual(['AGENTS.md:3', 'pkg/AGENTS.md:1']);
  });

  it('gives no hint inside code fences, also nested ones', () => {
    const dir = repo('fence', {
      'AGENTS.md': [
        '````markdown',
        '```',
        'so far',
        '```',
        'not yet',
        '````',
        '~~~',
        'no code yet',
        '~~~',
        'Built so far: the model.',
        '',
      ].join('\n'),
    });
    expect(hinted(dir)).toEqual(['AGENTS.md:10']);
  });

  it('gives no hint for a file without such wording, the template included', () => {
    const dir = repo('clean', {});
    fs.mkdirSync(dir);
    const file = path.join(dir, 'AGENTS.md');
    fs.copyFileSync(path.join(root, 'skills/shared/agents-md/templates/AGENTS.md'), file);
    fs.appendFileSync(file, 'Do not commit yet another lock file.\nAsk, so farm it out.\n');
    expect(hinted(dir)).toEqual([]);
  });

  it('rejects a bad --budget and an unknown option', () => {
    expect(run(tmp, '--budget', 'x').status).toBe(2);
    expect(run(tmp, '--ref-budget', '9000').status).toBe(2);
  });

  it('without a repository argument it uses the git toplevel', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--json'], { cwd: root, encoding: 'utf8' });
    expect(JSON.parse(r.stdout).root).toBe(root);
  });
});
