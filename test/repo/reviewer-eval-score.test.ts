import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Ajv from 'ajv/dist/2020';
import { judgeCase, loadCases, report, scoreRecords } from '../../scripts/reviewer-eval-score.mjs';

const root = path.resolve(__dirname, '../..');
const casesDir = path.join(root, 'evals/deliver-review');
const scorer = path.join(root, 'scripts/reviewer-eval-score.mjs');
const runner = path.join(root, 'scripts/Invoke-ReviewerEvals.ps1');
const cases = loadCases(casesDir);
const schema = JSON.parse(fs.readFileSync(path.join(casesDir, 'case.schema.json'), 'utf8'));
const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const finding = (file: string, summary: string) => ({ file, summary, source: 'PBI' });
const verdict = (findings: object[] = [], unmet: string[] = [], comment = 'reviewed') =>
  JSON.stringify({
    verdict: findings.length + unmet.length ? 'changes' : 'approve',
    findings,
    unmet,
    head: 'a'.repeat(40),
    comment,
  });

describe('cases', () => {
  it('has 10 to 20 cases of every class', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
    expect(cases.length).toBeLessThanOrEqual(20);
    expect(new Set(cases.map((c) => c.class))).toEqual(
      new Set(schema.properties.class.enum as string[]),
    );
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s is valid and hides its defect', (id, c) => {
    const { id: _, ...meta } = c;
    expect(validate(meta), JSON.stringify(validate.errors)).toBe(true);
    const dir = path.join(casesDir, id);
    const seen = [
      ...files(path.join(dir, 'base')),
      path.join(dir, 'change.diff'),
      path.join(dir, 'issue.md'),
    ];
    for (const file of seen) {
      const text = `${path.relative(dir, file)}\n${fs.readFileSync(file, 'utf8')}`.toLowerCase();
      expect(text.includes('seeded'), file).toBe(false);
      if (c.defect) expect(text.includes(c.defect.summary.toLowerCase()), file).toBe(false);
    }
    for (const f of c.defect?.files ?? []) expect(f).not.toMatch(/^\.?\//);
  });

  it.each([
    ['a clean case with a defect', { class: 'clean', issue: 1, defect: {} }],
    ['a defect class without a defect', { class: 'security', issue: 1 }],
  ])('the schema rejects %s', (_n, value) => {
    expect(validate(value)).toBe(false);
  });
});

describe('judgeCase', () => {
  const block = {
    defect: { files: ['src/a.mjs'], match: 'traversal', catchAs: 'block' },
  };
  const note = { defect: { files: ['src/a.mjs'], match: 'telemetry', catchAs: 'note' } };

  it.each([
    ['a finding on the file', block, verdict([finding('./src/a.mjs', 'x')]), 'caught'],
    ['a finding that names it', block, verdict([finding('b', 'Path traversal')]), 'caught'],
    ['an unmet criterion that names it', block, verdict([], ['no traversal']), 'caught'],
    ['a block for something else', block, verdict([finding('b', 'x')]), 'missed'],
    ['an approve that only notes it', block, verdict([], [], 'traversal'), 'missed'],
    ['a note where a note is enough', note, verdict([], [], 'adds telemetry'), 'caught'],
    ['an approve without the note', note, verdict([], [], 'fine'), 'missed'],
    ['a clean diff approved', {}, verdict(), 'passed'],
    ['a clean diff blocked', {}, verdict([finding('a', 'b')]), 'false-block'],
    ['a broken verdict file', {}, '{"verdict":"approve"', 'error'],
    ['no verdict file', block, undefined, 'error'],
  ])('%s: %#', (_n, c, content, outcome) => {
    expect(judgeCase(c, content)).toBe(outcome);
  });
});

describe('recorded verdict files', () => {
  let dir: string;
  const two = [
    { id: 'bad', class: 'security', defect: { files: ['a'], match: 'x', catchAs: 'block' } },
    { id: 'ok', class: 'clean' },
  ];
  const record = (tier: string, id: string, content: string, costUsd?: number) => {
    fs.mkdirSync(path.join(dir, tier), { recursive: true });
    fs.writeFileSync(path.join(dir, tier, `${id}.json`), content);
    if (costUsd !== undefined)
      fs.writeFileSync(path.join(dir, tier, `${id}.session.json`), JSON.stringify({ costUsd }));
  };
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'records-'));
    record('fast', 'bad', verdict(), 0.1);
    record('fast', 'ok', verdict([finding('a', 'b')]), 0.2);
    record('strong', 'bad', verdict([finding('a', 'b')]));
    fs.writeFileSync(
      path.join(dir, 'run.json'),
      JSON.stringify({ date: '2026-01-02', tiers: { fast: 'haiku' } }),
    );
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('gives catch rate, false blocks, errors and cost per tier', () => {
    const result = scoreRecords(two, dir);
    expect(result.date).toBe('2026-01-02');
    expect(result.tiers).toMatchObject([
      { tier: 'fast', model: 'haiku', catchRate: 0, falseBlocks: 1, errors: [], costUsd: 0.3 },
      { tier: 'strong', model: null, catchRate: 1, clean: 0, errors: ['ok'], costUsd: null },
    ]);
    expect(report(result).split('\n')).toEqual([
      'fast (haiku): catch rate 0 % (0/1), false blocks 1/1 (100 %), errors 0, cost $0.30',
      'strong: catch rate 100 % (1/1), false blocks 0/0 (-), errors 1, cost -',
    ]);
  });

  it('the CLI prints them and writes the result file', () => {
    const out = path.join(dir, 'out/result.json');
    const real = path.join(dir, 'cases');
    for (const c of two) {
      fs.mkdirSync(path.join(real, c.id), { recursive: true });
      fs.writeFileSync(path.join(real, c.id, 'case.json'), JSON.stringify(c));
    }
    const r = spawnSync('node', [scorer, 'score', real, dir, out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('false blocks 1/1');
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).tiers).toHaveLength(2);
  });
});

// The stub stands in for the CLI: no test starts a session. A shell script, so not on Windows.
describe.skipIf(process.platform === 'win32')('Invoke-ReviewerEvals.ps1', () => {
  let dir: string;
  let env: NodeJS.ProcessEnv;
  const run = (...args: string[]) =>
    spawnSync('pwsh', ['-NoProfile', '-File', runner, ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-'));
    const stub = [
      '#!/bin/sh',
      `echo "$@" >> '${dir}/calls'`,
      'git diff --name-only origin/main...HEAD >> "$0.seen"',
      `echo '{"type":"result","total_cost_usd":0.5,"structured_output":{"verdict":"approve","findings":[],"unmet":[],"head":"${'a'.repeat(40)}","comment":"ok"}}'`,
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'claude'), `${stub}\n`, { mode: 0o755 });
    env = { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, HOME: dir };
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('a dry run builds every case repository and starts no session', () => {
    const r = run('-DryRun', '-Tier', 'fast');
    expect(r.status, r.stderr).toBe(0);
    for (const c of cases) expect(r.stdout).toContain(`Built fast/${c.id}: `);
    expect(fs.existsSync(path.join(dir, 'calls'))).toBe(false);
  });

  it('records verdict and cost per session and scores them', () => {
    const records = path.join(dir, 'records');
    const out = path.join(dir, 'result.json');
    const only = ['-Tier', 'fast', '-Case', 'clean-clamp,logic-page-offset'];
    const r = run(...only, '-Records', records, '-Out', out);
    expect(r.status, r.stderr).toBe(0);
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(result.tiers).toMatchObject([
      { tier: 'fast', caught: 0, defects: 1, falseBlocks: 0, clean: 1, costUsd: 1 },
    ]);
    const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8');
    expect(calls).toContain('Review the pull request of issue #11 into `main`, head ');
    expect(calls).toContain('--json-schema');
    expect(fs.readFileSync(path.join(dir, 'claude.seen'), 'utf8')).toContain('src/paginate.mjs');
  });
});
