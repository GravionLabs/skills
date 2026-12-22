// The log line of a run without a language skill (#1962): the loop as a process, from a copy of `deliver` in a flat
// installation without language skills, over the fake world and the fake `claude` of `deliver/`.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const delivery = path.resolve(import.meta.dirname, '../../../skills/delivery');
let root: string;

const addSkill = (...parts: string[]) => {
  const dir = path.join(root, ...parts);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'SKILL.md'), '---\n---\n');
};

beforeAll(() => {
  // the real path: the script compares its own path with the one it was started by
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'loop-language-')));
  for (const name of ['deliver', 'planner'])
    cpSync(path.join(delivery, name), path.join(root, 'home', name), { recursive: true });
  addSkill('home/implementation');
  addSkill('home/lessons');
  mkdirSync(path.join(root, 'bin'));
  const claude = path.join(root, 'bin/claude');
  const fake = path.join(import.meta.dirname, 'deliver/loop-claude.mjs');
  writeFileSync(claude, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`);
  chmodSync(claude, 0o755);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.each([
  { installed: 'nowhere', skills: [], lines: 1 },
  { installed: 'only in the checkout of the loop', skills: ['ts-implementation'], lines: 0 },
])('logs $lines times that no language skill is installed: $installed', ({ skills, lines }) => {
  const dir = path.join(root, `case-${lines}`);
  const repo = path.join(dir, 'repo');
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/o/r.git'], { cwd: repo });
  for (const name of skills) addSkill(`case-${lines}`, 'repo/.agents/skills', name);
  const issue = (number: number) => ({ number, title: `[PBI] feat(x): ${number}`, ready: true });
  writeFileSync(path.join(dir, 'world.json'), JSON.stringify({ issues: [issue(12), issue(13)] }));
  writeFileSync(
    path.join(dir, 'plan.json'),
    JSON.stringify({ 12: { review: ['changes', 'approve'] } }),
  );
  const script = path.join(root, 'home/deliver/scripts/loop/main.mts');
  const run = spawnSync(process.execPath, [script, '12', '13'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`,
      FAKE_DIR: dir,
      DELIVER_LOOP_FAKES: path.join(import.meta.dirname, 'deliver/loop-fakes.mts'),
      HOME: dir,
      XDG_CONFIG_HOME: path.join(dir, 'config'),
      AGENT_EVENTS_DIR: path.join(dir, 'events'),
      DELIVER_STATE_DIR: path.join(dir, 'state'),
      DELIVER_APP_ID: '',
      DELIVER_APP_KEY_FILE: '',
      DELIVER_APP_KEY_COMMAND: '',
      DELIVER_APP_API_URL: '',
    },
  });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  // two issues, three worker sessions
  const sessions = readFileSync(path.join(dir, 'sessions.jsonl'), 'utf8');
  expect(sessions.match(/"kind":"work"/g)).toHaveLength(3);
  const hints = run.stdout.split('\n').filter((line) => line.includes('/skills-manage <stack>'));
  expect(hints).toHaveLength(lines);
});
