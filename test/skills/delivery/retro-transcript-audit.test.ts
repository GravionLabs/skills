import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const script = path.resolve(
  __dirname,
  '../../../skills/delivery/retro/scripts/transcript-audit.mts',
);
const root = mkdtempSync(path.join(tmpdir(), 'transcript-audit-'));
const folder = path.join(root, 'runs', '20261101T100000-100');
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
    [script, '--run', folder, '--projects', projects, '--repo', repo, ...args],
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
    jsonl(path.join(folder, 'issue-1-implement.1.jsonl'), [{}]);
    jsonl(path.join(folder, 'issue-1-review-1.1.jsonl'), [{}]);

    const session = (handle: string, id: string, harness = 'claude', dir = cwd) => ({
      type: 'deliver.session',
      deliver: { handle, session: { harness, id, cwd: dir } },
    });
    jsonl(path.join(events, 'run.jsonl'), [
      { type: 'run.started', ts: '2026-11-01T10:00:02.000Z', host: { 'jsonl-file.pid': '100' } },
      ...Object.keys(transcripts).map((nr) => session(`issue-${nr}-implement.1`, `s${nr}`)),
      session('issue-1-review-1.1', 's2'),
      session('issue-1-fix-1.1', 'other', 'copilot'),
      // the same session id exists, but in the directory of another cwd
      session('issue-7-implement.1', 's1', 'claude', '/work/elsewhere'),
      { type: 'step.started', task: 'issue-8', step: { name: 'fix-2' }, deliver: { role: 'x' } },
      // no worker: the pull request of the issue was open already
      {
        type: 'step.started',
        task: 'issue-9',
        step: { name: 'implement' },
        deliver: { role: 'x', resumed: 'pull-request' },
      },
    ]);
    for (const [nr, rows] of Object.entries(transcripts))
      jsonl(path.join(projects, slug, `s${nr}.jsonl`), rows);
    report = read('--events', events);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const of = (issue: number, step = 'implement') =>
    report.steps.find((s: { issue: number; step: string }) => s.issue === issue && s.step === step);

  it('reports each implement and fix step, and no review', () => {
    expect(
      report.steps.map((s: { issue: number; step: string; result: string }) => [
        s.issue,
        s.step,
        s.result,
      ]),
    ).toEqual([
      [1, 'implement', 'ok'],
      [1, 'fix-1', 'no transcript'],
      [2, 'implement', 'gate missing'],
      [3, 'implement', 'edit after gate'],
      [4, 'implement', 'gate failed'],
      [5, 'implement', 'gate failed'],
      [6, 'implement', 'gate failed'],
      [7, 'implement', 'no transcript'],
      [8, 'fix-2', 'no transcript'],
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

  it('says no transcript for the steps of the run folder when the events are gone', () => {
    const gone = read('--events', path.join(root, 'none'));
    expect(gone.events).toBeNull();
    expect(gone.steps).toEqual([
      {
        issue: 1,
        step: 'implement',
        harness: null,
        session: null,
        result: 'no transcript',
        line: null,
      },
    ]);
  });
});
