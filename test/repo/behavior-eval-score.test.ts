import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import Ajv from 'ajv/dist/2020';
import {
  analyzeTranscript,
  blindingWords,
  buildJudgePrompt,
  checkBlinding,
  parseJudgeReply,
  score,
} from '../../scripts/behavior-eval-score.mjs';

const line = (o: unknown) => JSON.stringify(o);
const scenario = {
  id: 's',
  prompt: 'Please look at change.patch',
  criteria: [
    { id: 'a', text: 'first' },
    { id: 'b', text: 'second' },
  ],
  variants: [
    { name: 'base', ref: 'main' },
    { name: 'change', ref: 'HEAD' },
  ],
};
const run = (variant: string, n: number, failed = false) => ({
  variant,
  run: n,
  output: `answer number ${n}`,
  skillFilesRead: [],
  invoked: [],
  failed,
});

describe('blinding', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('matches whole words only', () => {
    expect(blindingWords('my.test.ts and eval-set')).toEqual(['test', 'eval']);
    expect(blindingWords('latest contest attestation')).toEqual([]);
  });

  it('accepts a clean directory and prompt', () => {
    fs.mkdirSync(path.join(dir, 'ok/src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ok/src/format.ts'), 'export const x = 1;');
    expect(checkBlinding(path.join(dir, 'ok'), 'look at this')).toEqual([]);
  });

  it('reports names, contents and the prompt', () => {
    fs.mkdirSync(path.join(dir, 'bad/benchmark'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'bad/a.test.ts'), 'x');
    fs.writeFileSync(path.join(dir, 'bad/notes.md'), 'the judge reads this');
    const hits = checkBlinding(path.join(dir, 'bad'), 'this is an eval').join('\n');
    for (const w of ['prompt: "eval"', 'benchmark', 'a.test.ts', 'content notes.md: "judge"'])
      expect(hits).toContain(w);
  });

  it('checks only the names inside a skipped skill folder', () => {
    fs.mkdirSync(path.join(dir, 'skip/.claude/skills/x'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skip/.claude/skills/x/SKILL.md'), 'write a test');
    expect(checkBlinding(path.join(dir, 'skip'), 'hi', ['.claude/skills/x'])).toEqual([]);
    expect(checkBlinding(path.join(dir, 'skip'), 'hi')).toHaveLength(1);
  });

  it('accepts a skill file name only when a file of the skill folder mentions it', () => {
    const skill = path.join(dir, 'named/.claude/skills/x');
    fs.mkdirSync(path.join(skill, 'references'), { recursive: true });
    fs.writeFileSync(path.join(skill, 'SKILL.md'), 'load references/rules.md');
    fs.writeFileSync(path.join(skill, 'references/rules.md'), 'see test-rules.md');
    fs.writeFileSync(path.join(skill, 'references/test-rules.md'), 'x');
    fs.writeFileSync(path.join(skill, 'references/judge-notes.md'), 'x');
    expect(checkBlinding(path.join(dir, 'named'), 'hi', ['.claude/skills/x'])).toEqual([
      'name .claude/skills/x/references/judge-notes.md: "judge"',
    ]);
  });
});

describe('analyzeTranscript', () => {
  const t = [
    line({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', name: 'Skill', input: { skill: 'p:code-review' } },
          {
            type: 'tool_use',
            name: 'Read',
            input: { file_path: '/w/1/.claude/skills/code-review/SKILL.md' },
          },
          { type: 'tool_use', name: 'Read', input: { file_path: '/w/1/src/format.ts' } },
        ],
      },
    }),
    'not json',
    line({ type: 'result', is_error: false, result: 'final review' }),
  ].join('\n');

  it('takes skill files from tool calls, not from the answer', () => {
    const a = analyzeTranscript(t, '/w/1');
    expect(a.skillFilesRead).toEqual(['.claude/skills/code-review/SKILL.md']);
    expect(a.invoked).toEqual(['code-review']);
    expect(a.output).toBe('final review');
    expect(a.failed).toBe(false);
  });

  it('marks a session without a result or with an error as failed, max turns as ok', () => {
    expect(analyzeTranscript('').failed).toBe(true);
    expect(analyzeTranscript(line({ type: 'result', is_error: true, result: 'x' })).failed).toBe(
      true,
    );
    const max = line({
      type: 'result',
      subtype: 'error_max_turns',
      is_error: true,
      result: 'partial',
    });
    expect(analyzeTranscript(max).failed).toBe(false);
  });
});

describe('judge prompt and score', () => {
  const input = {
    scenario,
    meta: {},
    runs: [run('base', 1), run('base', 2, true), run('change', 1), run('change', 2)],
  };

  it('labels outputs neutrally, skips failed runs and keeps the variant out of the prompt', () => {
    const { prompt, key } = buildJudgePrompt(input, 7);
    expect(key).toHaveLength(3);
    expect(prompt).toContain('=== Output 3 ===');
    expect(prompt).not.toMatch(/Output 4/);
    expect(prompt).not.toMatch(/\bbase\b/);
    expect(buildJudgePrompt(input, 7).key).toEqual(key);
  });

  it('rejects an incomplete or out-of-range reply', () => {
    const { key } = buildJudgePrompt(input, 7);
    const crit = scenario.criteria;
    expect(() => parseJudgeReply('nope', key, crit)).toThrow(/JSON/);
    expect(() => parseJudgeReply('{"scores":[]}', key, crit)).toThrow(/misses output/);
    const bad = {
      scores: key.map((k: { label: string; variant: string }) => ({
        label: k.label,
        criteria: { a: 3, b: 1 },
      })),
    };
    expect(() => parseJudgeReply(JSON.stringify(bad), key, crit)).toThrow(/score of 0, 1 or 2/);
  });

  it('maps scores back to variants, names runs scored 0 and lists skill files per run', () => {
    const { key } = buildJudgePrompt(input, 7);
    const scores = key.map((k: { label: string; variant: string }) => ({
      label: k.label,
      criteria: { a: k.variant === 'change' ? 2 : 0, b: 1 },
    }));
    const reply = '```json\n' + JSON.stringify({ scores }) + '\n```';
    const out = score(
      {
        ...input,
        runs: input.runs.map((r) => ({ ...r, skillFilesRead: ['.claude/skills/x/SKILL.md'] })),
      },
      key,
      parseJudgeReply(reply, key, scenario.criteria),
    );
    const base = out.variants.find((v: { name: string }) => v.name === 'base')!;
    const change = out.variants.find((v: { name: string }) => v.name === 'change')!;
    expect(base.criteria[0]).toMatchObject({ id: 'a', mean: 0, failedRuns: [1] });
    expect(base.sessionFailures).toEqual([2]);
    expect(change.criteria[0]).toMatchObject({ mean: 2, failedRuns: [] });
    expect(change.criteria[1].scores).toEqual([1, 1]);
    expect(out.runs[0].skillFilesRead).toEqual(['.claude/skills/x/SKILL.md']);
    expect(out.runs[1].scores).toBeNull();
    expect(out.difference).toEqual({
      from: 'base',
      to: 'change',
      criteria: [
        { id: 'a', delta: 2 },
        { id: 'b', delta: 0 },
      ],
    });
  });

  it('states no difference for a variant without a scored run', () => {
    const one = { ...input, runs: [run('base', 1, true), run('change', 1)] };
    const { key } = buildJudgePrompt(one, 1);
    const scores = [{ label: '1', criteria: { a: 1, b: 1 } }];
    const out = score(
      one,
      key,
      parseJudgeReply(JSON.stringify({ scores }), key, scenario.criteria),
    );
    expect(out.difference.criteria.map((c: { delta: number | null }) => c.delta)).toEqual([
      null,
      null,
    ]);
  });
});

const repo = path.resolve(__dirname, '../..');
const script = path.join(repo, 'scripts/Invoke-BehaviorEvals.ps1');
const behavior = path.join(repo, 'evals/behavior');
const folders = fs
  .readdirSync(behavior, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(behavior, f), 'utf8'));
// `pwsh -File` needs its own process: only there does `a,b` arrive as one string
const dryRun = (...args: string[]) =>
  spawnSync('pwsh', ['-NoProfile', '-File', script, '-DryRun', '-Runs', '1', ...args], {
    encoding: 'utf8',
  });

describe('scenario files', () => {
  const validate = new Ajv({ allErrors: true, strict: false }).compile(
    read('scenario.schema.json'),
  );

  it('the five most loaded skills have a scenario that compares with and without', () => {
    const compared = folders
      .map((f) => read(`${f}/scenario.json`))
      .filter((s) => s.variants.some((v: { ref: string }) => v.ref === 'none'))
      .map((s) => path.basename(s.skill))
      .sort();
    expect(compared).toEqual([
      'code-review',
      'deliver',
      'deliver-review',
      'github-issue',
      'github-pull-request',
    ]);
  });

  it.each(folders)('%s passes the schema and its skeleton and prompt are blind', (folder) => {
    const sc = read(`${folder}/scenario.json`);
    validate(sc);
    expect(validate.errors ?? []).toEqual([]);
    expect(sc.id).toBe(folder);
    expect(fs.existsSync(path.join(repo, sc.skill, 'SKILL.md'))).toBe(true);
    expect(checkBlinding(path.join(behavior, folder, sc.skeleton), sc.prompt)).toEqual([]);
  });
});

describe('runner', () => {
  it('takes two refs as one comma-separated -Ref value', () => {
    const r = dryRun('-Ref', 'HEAD,HEAD');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout.match(/at HEAD, 1 runs, skill folder present/g)).toHaveLength(2);
  });

  // the runner's blinding check also covers the names inside the exported skill folder
  // a scenario that compares two refs needs a branch a shallow clone does not have
  it.each(folders.filter((f) => read(`${f}/scenario.json`).variants[0].ref === 'none'))(
    '%s: -DryRun lists both variants, one without the skill folder',
    (folder) => {
      const r = dryRun('-Scenario', path.join(behavior, folder));
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/Variant without: without skills\/.*, skill folder absent/);
      expect(r.stdout).toMatch(/Variant with: skills\/.* at HEAD, .*skill folder present/);
      expect(r.stdout.match(/Candidate: claude -p/g)).toHaveLength(2);
    },
  );
});
