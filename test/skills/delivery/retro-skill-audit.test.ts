import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

// `retro` and its script skill-audit.mts, from a flat installation without language skills
const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'skill-audit-')));
const script = path.join(root, 'flat', 'retro', 'scripts', 'skill-audit.mts');
const repo = path.join(root, 'repo');
const claudeDir = path.join(root, 'claude');
const copilotDir = path.join(root, 'copilot');
const worktree = path.join(repo, '.worktrees', 'wt-1');
const skillFile = (name: string) => `/s/${name}/SKILL.md`;

const jsonl = (file: string, rows: unknown[]) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n{"torn":`);
};
let ids = 0;

// Claude Code
const claudeRow = (type: string, content: unknown, cwd = repo) => ({
  type,
  cwd,
  timestamp: '2026-12-01T10:00:00.000Z',
  message: { content },
});
function claudeCall(name: string, input: object, isError = false, cwd = repo) {
  const id = `toolu_${++ids}`;
  return [
    claudeRow('assistant', [{ type: 'tool_use', id, name, input }], cwd),
    claudeRow(
      'user',
      [{ type: 'tool_result', tool_use_id: id, content: 'x', is_error: isError }],
      cwd,
    ),
  ];
}
const claudeFile = (cwd: string, ...rest: string[]) =>
  path.join(claudeDir, cwd.replace(/[^A-Za-z0-9]/g, '-'), ...rest);

// GitHub Copilot CLI
const event = (type: string, data: object, agentId?: string) => ({
  type,
  data,
  timestamp: '2026-12-02T10:00:00.000Z',
  ...(agentId ? { agentId } : {}),
});
const start = (cwd: string) => event('session.start', { context: { cwd } });
const invoked = (name: string, agentId?: string) =>
  event(agentId ? 'skill.invoked_ref' : 'skill.invoked', { name }, agentId);
function copilotCall(toolName: string, args: unknown, done: object = {}, agentId?: string) {
  const toolCallId = `call_${++ids}`;
  return [
    event('tool.execution_start', { toolCallId, toolName, arguments: args }, agentId),
    event('tool.execution_complete', { toolCallId, success: true, ...done }, agentId),
  ];
}
const patch = (file: string) => `*** Begin Patch\n*** Update File: ${file}\n@@\n+x\n*** End Patch`;

const run = (...args: string[]) =>
  spawnSync(
    process.execPath,
    [script, '--repo', repo, '--claude-dir', claudeDir, '--copilot-dir', copilotDir, ...args],
    { encoding: 'utf8' },
  );
const read = (...args: string[]) => {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

describe('skill-audit.mts', () => {
  let report: ReturnType<typeof read>;
  const of = (session: string, agent: string | null = null) =>
    report.sessions.find(
      (s: { session: string; agent: string | null }) => s.session === session && s.agent === agent,
    );

  beforeAll(() => {
    const skills = path.resolve(__dirname, '../../../skills/delivery');
    for (const name of ['retro', 'deliver'])
      cpSync(path.join(skills, name), path.join(root, 'flat', name), { recursive: true });
    mkdirSync(repo);
    expect(spawnSync('git', ['init', '-q', repo]).status).toBe(0);
    for (const name of ['implementation', 'ts-implementation', 'ts-test', 'rust-implementation'])
      jsonl(path.join(repo, '.agents', 'skills', name, 'SKILL.md'), []);

    // the worktree is gone from git, its sessions still count
    jsonl(claudeFile(worktree, 'c1.jsonl'), [
      claudeRow(
        'user',
        '<command-message>implementation</command-message>\n<command-name>/implementation</command-name>',
        worktree,
      ),
      claudeRow('user', '<command-name>/ts-test</command-name>', worktree),
      ...claudeCall('Edit', { file_path: `${worktree}/src/a.ts` }, false, worktree),
      ...claudeCall('Skill', { skill: 'ts-implementation' }, false, worktree),
      ...claudeCall('Write', { file_path: '/tmp/b.rs' }, false, worktree),
      ...claudeCall('Edit', { file_path: `${worktree}/failed.rs` }, true, worktree),
    ]);
    jsonl(claudeFile(worktree, 'c1', 'subagents', 'agent-a1.jsonl'), [
      { ...claudeCall('Edit', { file_path: 'b.ts' }, false, worktree)[0], isSidechain: true },
      { ...claudeRow('user', [], worktree), isSidechain: true },
    ]);
    // the subagent's edit has a result
    jsonl(
      claudeFile(worktree, 'c1', 'subagents', 'agent-a2.jsonl'),
      claudeCall('Edit', { file_path: 'b.ts' }, false, worktree).map((r) => ({
        ...r,
        isSidechain: true,
      })),
    );
    // another repository whose slug starts like the one of this
    jsonl(
      claudeFile(`${repo}-other`, 'c2.jsonl'),
      claudeCall('Edit', { file_path: 'a.ts' }, false, `${repo}-other`),
    );

    jsonl(path.join(copilotDir, 'g1', 'events.jsonl'), [
      start(repo),
      invoked('implementation'),
      ...copilotCall('view', { path: skillFile('ts-implementation') }),
      ...copilotCall(
        'bash',
        { command: `cat ${skillFile('ts-test')}` },
        { result: { content: '' } },
      ),
      // the recorded files win over the text of the patch
      ...copilotCall('apply_patch', patch('other.py'), {
        fileEdits: [{ path: `${repo}/src/a.ts`, kind: 'edit' }],
      }),
      ...copilotCall('apply_patch', patch('failed.go'), { success: false }),
      invoked('implementation', 'sub'),
      ...copilotCall('apply_patch', patch('src/lib.rs'), {}, 'sub'),
      ...copilotCall('create', { path: `${repo}/b.rs` }, {}, 'sub'),
    ]);
    jsonl(path.join(copilotDir, 'g2', 'events.jsonl'), [
      start('/work/elsewhere'),
      ...copilotCall('create', { path: 'a.ts' }),
    ]);
    report = read('--since', '2026-01-01');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('lists only the agents that worked in the repository', () => {
    expect(
      report.sessions.map((s: Record<string, unknown>) => [s.harness, s.session, s.agent, s.edits]),
    ).toEqual([
      ['claude', 'c1', null, 1],
      ['claude', 'c1', 'a2', 1],
      ['copilot', 'g1', null, 1],
      ['copilot', 'g1', 'sub', 2],
    ]);
  });

  it('reads a Claude Code session: a typed skill, a late load and a gap', () => {
    expect(of('c1')).toMatchObject({
      loaded: ['implementation', 'ts-implementation'],
      late: [{ skill: 'ts-implementation', file: 'src/a.ts' }],
      missing: [{ skill: 'ts-test', file: 'src/a.ts' }],
    });
  });

  it('does not credit a subagent with the skills of its caller', () => {
    expect(of('c1', 'a2')).toMatchObject({
      loaded: [],
      missing: [
        { skill: 'implementation', file: 'b.ts' },
        { skill: 'ts-implementation', file: 'b.ts' },
        { skill: 'ts-test', file: 'b.ts' },
      ],
    });
  });

  it('reads a Copilot session: skill events, view, shell and recorded edits', () => {
    expect(of('g1')).toMatchObject({
      loaded: ['implementation', 'ts-implementation', 'ts-test'],
      expected: ['implementation', 'ts-implementation', 'ts-test'],
      missing: [],
      late: [],
    });
  });

  it('separates a Copilot subagent and reads edits the client did not record', () => {
    expect(of('g1', 'sub')).toMatchObject({
      loaded: ['implementation'],
      missing: [{ skill: 'rust-implementation', file: 'src/lib.rs' }],
      notInstalled: ['rust-test'],
    });
  });

  it('sums up per client and skill', () => {
    expect(report.skills).toContainEqual({
      harness: 'claude',
      skill: 'ts-implementation',
      expected: 2,
      inTime: 0,
      late: 1,
      missing: 1,
      notInstalled: 0,
    });
    expect(report.skills).toContainEqual({
      harness: 'copilot',
      skill: 'rust-test',
      expected: 1,
      inTime: 0,
      late: 0,
      missing: 0,
      notInstalled: 1,
    });
  });

  it('filters by client, session and time', () => {
    const names = (...args: string[]) =>
      read(...args).sessions.map((s: { session: string }) => s.session);
    expect(names('--harness', 'copilot')).toEqual(['g1', 'g1']);
    expect(names('--session', 'c1')).toEqual(['c1', 'c1']);
    expect(names('--since', '2999-01-01')).toEqual([]);
  });

  it.each([
    [['--harness', 'cursor'], 'unknown harness cursor'],
    [['--since', 'soon'], '--since soon'],
    [['--repo', root], 'no git repository'],
  ])('refuses %j', (args, message) => {
    const result = run(...args);
    expect(result.status).toBe(64);
    expect(result.stderr).toContain(message);
  });
});
