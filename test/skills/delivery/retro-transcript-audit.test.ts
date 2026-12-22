import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const script = path.resolve(
  __dirname,
  '../../../skills/delivery/retro/scripts/transcript-audit.mts',
);
const root = mkdtempSync(path.join(tmpdir(), 'transcript-audit-'));
const events = path.join(root, 'events');
const projects = path.join(root, 'projects');
const repo = path.join(root, 'repo');
// never created: the audit takes only the slug of the cwd
const cwd = '/work/my.repo/.worktrees/wt-1';
const slug = '-work-my-repo--worktrees-wt-1';

const jsonl = (file: string, rows: unknown[]) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
};
const message = (type: string, block: unknown) => ({ type, message: { content: [block] } });
let ids = 0;
function call(name: string, input: object, content = 'done', is_error = false) {
  const id = `toolu_${++ids}`;
  return [
    message('assistant', { type: 'tool_use', id, name, input }),
    message('user', { type: 'tool_result', tool_use_id: id, content, is_error }),
  ];
}
const edit = (file = `${cwd}/a.ts`) => call('Edit', { file_path: file });
const bash = (command: string, content?: string, isError?: boolean) =>
  call('Bash', { command }, content, isError);
const green = () => bash('pnpm run check:changed | tail -3', 'check:changed: ok (1 changed file)');

// issue number -> transcript rows
const transcripts: Record<number, unknown[]> = {
  // a scratch file outside the worktree after the gate is no edit
  1: [...edit(), ...green(), ...call('Write', { file_path: '/tmp/body.md' })],
  // text that only mentions the gate is no run of it
  2: [
    ...edit(),
    ...bash("cat > /tmp/b <<'EOF'\nran pnpm check:changed\nEOF"),
    ...bash('git commit -m "after pnpm check:changed"'),
  ],
  3: [...green(), ...edit('src/relative.ts')],
  // piped: the exit code is hidden, the output says failed
  4: [...edit(), ...bash('pnpm check:changed | tail', 'check:changed failed: tests')],
  5: [...edit(), ...bash('pwsh "/s/Invoke-Gate.ps1"', 'Exit code 1', true)],
  6: [...edit(), ...bash('pnpm check:changed', 'Command running in background with ID: b1')],
};

const run = (...args: string[]) =>
  spawnSync(
    process.execPath,
    [script, '--run', 'run', '--projects', projects, '--repo', repo, ...args],
    { encoding: 'utf8' },
  );
const read = (...args: string[]) => {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

describe('transcript-audit.mts', () => {
  let report: ReturnType<typeof read>;
  beforeAll(() => {
    mkdirSync(path.join(repo, '.agents'), { recursive: true });
    writeFileSync(path.join(repo, '.agents', 'config.json'), '{"gate":"pnpm check:changed"}');
    const session = (handle: string, id: string, harness = 'claude', dir = cwd) => ({
      type: 'deliver.session',
      deliver: { handle, session: { harness, id, cwd: dir } },
    });
    jsonl(path.join(events, 'run.jsonl'), [
      { type: 'run.started', profiles: ['deliver@3'] },
      ...Object.keys(transcripts).map((nr) => session(`issue-${nr}-work-1`, `s${nr}`)),
      session('issue-1-review-1', 's2'),
      session('issue-1-work-2', 'other', 'copilot'),
      // the same session id exists, but in the directory of another cwd
      session('issue-7-work-1', 's1', 'claude', '/work/elsewhere'),
      { type: 'step.started', task: 'issue-8', step: { name: 'work-2' } },
      // a review and a merge are no worker sessions
      { type: 'step.started', task: 'issue-9', step: { name: 'review-1' } },
      { type: 'step.started', task: 'issue-9', step: { name: 'merge' } },
    ]);
    for (const [nr, rows] of Object.entries(transcripts))
      jsonl(path.join(projects, slug, `s${nr}.jsonl`), rows);
    report = read('--events', events);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const of = (issue: number, step = 'work-1') =>
    report.steps.find((s: { issue: number; step: string }) => s.issue === issue && s.step === step);

  it('reports each worker session, and no review', () => {
    expect(
      report.steps.map((s: { issue: number; step: string; result: string }) => [
        s.issue,
        s.step,
        s.result,
      ]),
    ).toEqual([
      [1, 'work-1', 'ok'],
      [1, 'work-2', 'no transcript'],
      [2, 'work-1', 'gate missing'],
      [3, 'work-1', 'edit after gate'],
      [4, 'work-1', 'gate failed'],
      [5, 'work-1', 'gate failed'],
      [6, 'work-1', 'gate failed'],
      [7, 'work-1', 'no transcript'],
      [8, 'work-2', 'no transcript'],
    ]);
  });

  it('names the session and the transcript line of the last edit', () => {
    expect(of(3)).toMatchObject({ session: 's3', harness: 'claude', line: 3 });
  });

  it('takes the exit code of a background gate from its notification', () => {
    const id = `toolu_${++ids}`;
    jsonl(path.join(projects, slug, 's6.jsonl'), [
      message('assistant', {
        type: 'tool_use',
        id,
        name: 'Bash',
        input: { command: 'pnpm check:changed' },
      }),
      message('user', {
        type: 'tool_result',
        tool_use_id: id,
        content: 'Command running in background with ID: b1',
      }),
      { content: `<tool-use-id>${id}</tool-use-id> completed (exit code 0)` },
    ]);
    report = read('--events', events);
    expect(of(6).result).toBe('ok');
  });

  it('refuses a run without events', () => {
    const gone = run('--events', path.join(root, 'none'));
    expect(gone.status).toBe(64);
    expect(gone.stderr).toContain('no events of a deliver@3 run');
  });
});

describe('transcript-audit.mts skills', () => {
  // a flat installation without language skills, so that only the repository has them
  const flat = path.join(root, 'flat');
  const web = path.join(root, 'web');
  const read1 = (file: string, content?: string, isError?: boolean) =>
    call('Read', { file_path: file }, content, isError);
  const skill = (name: string) => `/s/ts/${name}/SKILL.md`;
  const sessions: Record<number, unknown[]> = {
    // every way of loading, in the order of the first load
    1: [
      ...read1(skill('implementation')),
      ...bash(`cat "${skill('ts-implementation')}" | head -50`),
      ...call('Skill', { skill: 'plugin:ts-test' }),
      ...read1(skill('implementation')),
      ...edit(),
    ],
    // nothing here loads a skill
    2: [
      ...read1(skill('failed-read'), 'File does not exist.', true),
      ...call('Skill', { skill: 'failed-skill' }, 'Unknown skill', true),
      ...bash(`cat ${skill('gone')} | head`, `cat: ${skill('gone')}: No such file or directory`),
      ...bash(`ls ${skill('listed')}; grep -n x ${skill('searched')}`),
      ...bash(`echo "cat ${skill('quoted')}"; git add ${skill('added')}`),
      ...bash(`cat > /tmp/b <<'EOF'\ncat ${skill('written')}\nEOF`),
      ...bash(`cat ${skill('copied')} > /tmp/copy; sed -i s/a/b/ ${skill('changed')}`),
      ...bash(`cat ${skill('counted')} | wc -l`),
      ...edit(`${cwd}/skills/ts/ts-test/SKILL.md`),
      ...edit(),
    ],
    3: [...read1(skill('ts-test')), ...call('Write', { file_path: '/tmp/a.ts' })],
    4: [...edit(`${cwd}/app/src/a.ts`), ...edit(`${cwd}/app/src/a.html`), ...edit()],
    6: ['a.rs', 'a.cs', 'a.kts'].flatMap((file) => edit(`${cwd}/${file}`)),
    7: edit(`${cwd}/a.kt`),
  };
  let steps: Record<string, unknown>[];

  beforeAll(() => {
    const skills = path.resolve(__dirname, '../../../skills/delivery');
    for (const name of ['retro', 'deliver'])
      cpSync(path.join(skills, name), path.join(flat, name), { recursive: true });
    for (const name of ['implementation', 'ts-implementation', 'ng-implementation', 'ng-test'])
      jsonl(path.join(web, '.agents', 'skills', name, 'SKILL.md'), []);
    jsonl(path.join(web, 'app', 'angular.json'), [{}]);
    jsonl(path.join(events, 'skills.jsonl'), [
      { type: 'run.started', profiles: ['deliver@3'] },
      ...[1, 2, 3, 4, 5, 6, 7].map((nr) => ({
        type: 'deliver.session',
        deliver: {
          handle: `issue-${nr}-work-1`,
          session: { harness: 'claude', id: `k${nr}`, cwd },
        },
      })),
    ]);
    for (const [nr, rows] of Object.entries(sessions))
      jsonl(path.join(projects, slug, `k${nr}.jsonl`), rows);
    const result = spawnSync(
      process.execPath,
      [
        path.join(flat, 'retro', 'scripts', 'transcript-audit.mts'),
        '--run',
        'skills',
        '--events',
        events,
        '--projects',
        projects,
        '--repo',
        web,
      ],
      { encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(0);
    steps = JSON.parse(result.stdout).steps;
  });

  it('lists the loaded skills of the Read tool, a shell command and the Skill tool', () => {
    expect(steps[0]).toMatchObject({
      loaded: ['implementation', 'ts-implementation', 'ts-test'],
      missing: [],
      notInstalled: ['ts-test'],
    });
  });

  it('counts no failed read, mention or edit, and names the file a missing skill is for', () => {
    expect(steps[1]).toMatchObject({
      result: 'gate missing',
      loaded: [],
      expected: ['implementation', 'ts-implementation', 'ts-test'],
      missing: [
        { skill: 'implementation', file: 'skills/ts/ts-test/SKILL.md' },
        { skill: 'ts-implementation', file: 'a.ts' },
      ],
      notInstalled: ['ts-test'],
    });
  });

  it('expects nothing of a session without edits', () => {
    expect(steps[2]).toMatchObject({ expected: [], missing: [], notInstalled: [] });
  });

  it('expects the Angular skills below an angular.json', () => {
    expect(steps[3]).toMatchObject({
      expected: ['implementation', 'ng-implementation', 'ng-test', 'ts-implementation', 'ts-test'],
      missing: [
        { skill: 'implementation', file: 'app/src/a.ts' },
        { skill: 'ng-implementation', file: 'app/src/a.ts' },
        { skill: 'ng-test', file: 'app/src/a.ts' },
        { skill: 'ts-implementation', file: 'a.ts' },
      ],
    });
  });

  it('expects the skills of the file extension for Rust, C# and Kotlin', () => {
    const kotlin = ['kt-implementation', 'kt-test'];
    expect(steps[5]!.expected).toEqual([
      'implementation',
      'rs-implementation',
      'rs-test',
      'cs-implementation',
      'cs-test',
      ...kotlin,
    ]);
    expect(steps[6]!.expected).toEqual(['implementation', ...kotlin]);
  });

  it('adds no skill field to a session without a transcript', () => {
    expect(steps[4]).toEqual({
      issue: 5,
      step: 'work-1',
      harness: 'claude',
      session: 'k5',
      result: 'no transcript',
      line: null,
    });
  });
});
