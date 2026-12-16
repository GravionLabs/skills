import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const scripts = path.resolve(__dirname, '../../../skills/delivery/retro/scripts');
const root = mkdtempSync(path.join(tmpdir(), 'retro-run-metrics-'));
const events = path.join(root, 'events');
const repo = path.join(root, 'repo');

const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 10, minute)).toISOString();
const run = (id: string, day: number, rows: object[], origin = 'acme/widgets', profile = 3) =>
  writeFileSync(
    path.join(events, `${id}.jsonl`),
    [
      {
        type: 'run.started',
        ts: `2026-12-${day}T10:00:00.000Z`,
        profiles: [`deliver@${profile}`],
        origin: { repo: origin },
        subject: { kind: 'github.repository', id: origin },
      },
      ...rows,
    ]
      .map((row) => `${JSON.stringify(row)}\n`)
      .join(''),
  );
const task = (nr: number) => `issue-${nr}`;
const started = (nr: number, title: string) => ({
  type: 'task.started',
  ts: at(0),
  task: task(nr),
  subject: { kind: 'github.issue', title: `#${nr} ${title}` },
});
const session = (
  nr: number,
  name: string,
  minute: number,
  start: object,
  end: { outcome: string; text?: string; verdict?: string },
) => [
  {
    type: 'step.started',
    ts: at(minute),
    task: task(nr),
    step: { name },
    deliver: { tier: 'standard', model: 'sonnet', ...start },
  },
  {
    type: 'step.finished',
    ts: at(minute + 3),
    task: task(nr),
    step: { name },
    outcome: end.outcome,
    ...(end.text && { text: end.text }),
    ...(end.verdict && { deliver: { verdict: end.verdict } }),
  },
];
const merged = (nr: number, pull: number) => ({
  type: 'task.finished',
  ts: at(20),
  task: task(nr),
  outcome: 'succeeded',
  deliver: { end: 'merged', pull },
});
const needsYou = (nr: number, reason: string) => ({
  type: 'task.finished',
  ts: at(10),
  task: task(nr),
  outcome: 'failed',
  deliver: { end: 'needs you', reason },
});
const ok = { outcome: 'succeeded' };

const call = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(scripts, script), '--events', events, ...args], {
    cwd: repo,
    encoding: 'utf8',
  });
const read = (...args: string[]) => {
  const result = call('run-metrics.mts', ...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

beforeAll(() => {
  mkdirSync(events);
  mkdirSync(repo);
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repo });
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://github.com/acme/widgets.git');
  run('first', 13, [
    started(12, 'feat: dialog'),
    ...session(12, 'work-1', 1, { cause: 'new' }, { outcome: 'failed', text: 'timeout: no end' }),
    needsYou(12, 'the worker is blocked: no token'),
  ]);
  run('second', 14, [
    started(11, 'fix: list'),
    ...session(11, 'work-1', 1, { cause: 'new' }, ok),
    ...session(11, 'review-1', 5, {}, { ...ok, verdict: 'changes' }),
    ...session(11, 'work-2', 9, { cause: 'review' }, ok),
    ...session(11, 'review-2', 13, {}, { ...ok, verdict: 'approve' }),
    { type: 'step.started', ts: at(19), task: task(11), step: { name: 'merge' } },
    merged(11, 41),
    started(12, 'feat: dialog'),
    ...session(12, 'work-1', 1, { cause: 'new' }, ok),
    ...session(12, 'review-1', 5, {}, { ...ok, verdict: 'approve' }),
    merged(12, 42),
    started(13, 'feat: table | wide'),
    ...session(13, 'work-1', 1, { cause: 'new' }, ok),
    needsYou(13, 'red on main too: ci'),
    { type: 'run.finished', ts: at(30), outcome: 'succeeded', text: 'exit 2' },
  ]);
  run('foreign', 15, [started(11, 'x'), merged(11, 7)], 'acme/other');
  run('old-loop', 16, [started(11, 'x'), merged(11, 8)], 'acme/widgets', 2);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('run-metrics.mts', () => {
  let newest: ReturnType<typeof read>;
  let both: ReturnType<typeof read>;
  beforeAll(() => {
    newest = read();
    both = read('--issues', '11,#12,13,99');
  });
  const issue = (data: ReturnType<typeof read>, nr: number) =>
    data.issues.find((i: { issue: number }) => i.issue === nr);

  it('takes the newest deliver@3 run of this repository', () => {
    expect(newest.runs).toEqual([
      {
        run: 'second',
        file: path.join(events, 'second.jsonl'),
        outcome: 'succeeded',
        text: 'exit 2',
      },
    ]);
  });

  it('gives the outcome, the worker sessions with their cause and the reviews with their verdict', () => {
    expect(issue(newest, 11)).toMatchObject({
      title: 'fix: list',
      outcome: 'merged',
      pr: 'https://github.com/acme/widgets/pull/41',
      minutes: 20,
      workers: [
        { n: 1, cause: 'new', outcome: 'succeeded', model: 'sonnet', seconds: 180 },
        { n: 2, cause: 'review' },
      ],
      reviews: [
        { n: 1, verdict: 'changes' },
        { n: 2, verdict: 'approve' },
      ],
      reviewRounds: 2,
      fixRounds: 1,
    });
  });

  it('lists why an issue needs a person', () => {
    expect(newest.needsYou).toEqual([{ issue: 13, reason: 'red on main too: ci', run: 'second' }]);
  });

  it('merges runs by issue: the last run wins', () => {
    expect(both.runs.map((r: { run: string }) => r.run)).toEqual(['first', 'second']);
    expect(both.issues.map((i: { issue: number }) => i.issue)).toEqual([11, 12, 13]);
    expect(issue(both, 12)).toMatchObject({
      run: 'second',
      earlierRuns: ['first'],
      outcome: 'merged',
    });
    expect(both.uncovered).toEqual([99]);
  });

  it('names why a session ended without a result, and a run without an end', () => {
    const one = read('--run', 'first');
    expect(one.runs).toMatchObject([{ run: 'first', outcome: null, text: null }]);
    expect(issue(one, 12).workers).toMatchObject([{ outcome: 'failed', error: 'timeout: no end' }]);
  });

  it('takes a run by its event file', () => {
    expect(read('--run', path.join(events, 'foreign.jsonl')).runs).toMatchObject([
      { run: 'foreign' },
    ]);
  });

  it.each(['old-loop', 'gone'])('does not read %s', (value) => {
    expect(read('--run', value)).toMatchObject({ runs: [], missing: [value], issues: [] });
  });

  it.each([
    [['--issues', 'x'], '--issues takes issue numbers'],
    [['--issues', '1', '--milestone', 'M1'], 'exclude each other'],
  ])('refuses %j', (args, message) => {
    const result = call('run-metrics.mts', ...args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
  });
});

describe('run-report.mts', () => {
  it('renders the run next to its events', () => {
    const result = call('run-report.mts', '--run', 'second');
    expect(result.status, result.stderr).toBe(0);
    const file = path.join(events, 'second', 'report.md');
    expect(result.stdout.trim()).toBe(file);
    const report = readFileSync(file, 'utf8');
    expect(report.split('\n')).toEqual(
      expect.arrayContaining([
        'Outcome: succeeded: exit 2',
        '  n0["work 1: new<br/>sonnet · 3 min"]',
        '  n0 --> n1 --> n2 --> n3 --> fin',
        '| #11 | merged | 2: new, review | 2: changes, approve | 20 min |',
        '- #13: red on main too: ci',
        '## #13 feat: table wide',
      ]),
    );
  });

  it('renders nothing for a run of the old loop', () => {
    const result = call('run-report.mts', '--run', 'old-loop');
    expect(result.status).toBe(1);
    expect(existsSync(path.join(events, 'old-loop'))).toBe(false);
  });
});
