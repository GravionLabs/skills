// The project gate (#1652): the `gate` command of `.agents/config.json` at the merge base, run in a worktree of its own
// at the pushed head with `DELIVER_BASE`; a failed command, a timeout and a missing gate, against a real repository.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ProjectGateInput,
  installCommand,
  projectGate,
} from '../../../skills/delivery/deliver/scripts/gates/project-gate.mts';

let dir: string;
let root: string;
let head: string;
const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'project-gate-'));
  const origin = path.join(dir, 'origin.git');
  root = path.join(dir, 'repo');
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', '-b', 'release/next', root]);
  const commit = (message: string) =>
    git(
      root,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      message,
    );
  commit('first');
  git(root, 'remote', 'add', 'origin', origin);
  git(root, 'push', '-q', 'origin', 'release/next');
  git(root, 'switch', '-q', '-c', 'feat/7-x');
  writeFileSync(path.join(root, 'marker.txt'), 'the pushed head\n');
  git(root, 'add', 'marker.txt');
  commit('the change');
  git(root, 'push', '-q', 'origin', 'feat/7-x');
  head = git(root, 'rev-parse', 'HEAD');
  git(root, 'switch', '-q', 'release/next');
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The gate with `config` as `.agents/config.json` at the merge base. */
const gateWith = (
  config: object | string | undefined,
  timeoutMs?: number,
  more: Partial<ProjectGateInput> = {},
) =>
  projectGate({
    tracker: {
      fileAt: (sha, file) => {
        expect([sha, file]).toEqual(['merge-base-sha', '.agents/config.json']);
        return typeof config === 'string' || config === undefined ? config : JSON.stringify(config);
      },
    },
    mergeBase: 'merge-base-sha',
    head,
    branch: 'feat/7-x',
    base: 'release/next',
    root,
    issue: 7,
    ...(timeoutMs !== undefined && { timeoutMs }),
    ...more,
  });
const node = (code: string) => `node -e "${code}"`;
const gateDir = () => path.join(root, '.worktrees', 'wt-7-gate');

describe('projectGate (#1652)', () => {
  it.each([[undefined], [{ gate: false }], [{ gate: '  ' }]])(
    'passes as skipped without a gate (%j), and makes no worktree',
    async (config) => {
      const found = await gateWith(config);
      expect(found).toMatchObject({
        result: 'pass',
        reason: 'skipped: no gate configured',
        evidence: { skipped: true },
      });
      expect(existsSync(gateDir())).toBe(false);
    },
  );

  it('fails on an invalid gate key, without output: no fix round can repair it', async () => {
    const found = await gateWith({ gate: 3 });
    expect(found.result).toBe('fail');
    expect(found.reason).toMatch(/gate is not a string or false/);
    expect(found.evidence.output).toBeUndefined();
  });

  it('passes a green command run at the pushed head, and removes its worktree', async () => {
    const found = await gateWith({
      gate: node("require('fs').readFileSync('marker.txt')"),
    });
    expect(found).toMatchObject({ result: 'pass', evidence: { head } });
    expect(existsSync(gateDir())).toBe(false);
  });

  it('fails a red command with its output, the step and DELIVER_BASE set to the base', async () => {
    const found = await gateWith({
      gate: node("console.log('base=' + process.env.DELIVER_BASE); process.exit(3)"),
    });
    expect(found).toMatchObject({
      result: 'fail',
      reason: 'gate failed (exit 3)',
      evidence: { step: 'gate', code: 3, head },
    });
    expect(found.evidence.output).toContain('base=release/next');
    expect(existsSync(gateDir())).toBe(false);
  });

  it('stops a command that runs past the timeout: red with the reason timeout', async () => {
    const begun = Date.now();
    const found = await gateWith(
      { gate: node("console.log('slow'); setTimeout(() => {}, 20000)") },
      1500,
    );
    expect(found).toMatchObject({
      result: 'fail',
      reason: 'timeout',
      evidence: { timedOut: true },
    });
    expect(Date.now() - begun).toBeLessThan(10_000);
    expect(existsSync(gateDir())).toBe(false);
  });

  it('runs with the environment of a session: no way to mint an App token, deliver.workerEnv set', async () => {
    const hidden = [
      'DELIVER_SESSION_TOKEN',
      'DELIVER_APP_ID',
      'DELIVER_APP_KEY_FILE',
      'DELIVER_APP_KEY_COMMAND',
      'DELIVER_APP_API_URL',
      'DELIVER_REVIEW_FILE',
    ];
    const env = { ...process.env, ...Object.fromEntries(hidden.map((n) => [n, 'secret'])) };
    const found = await gateWith(
      {
        gate: node(
          "console.log(JSON.stringify(Object.keys(process.env).filter(k => k.startsWith('DELIVER_')))); console.log('w=' + process.env.WORKER_X); process.exit(1)",
        ),
      },
      undefined,
      { env, workerEnv: { WORKER_X: 'set' } },
    );
    const output = String(found.evidence.output);
    for (const name of hidden) expect(output).not.toContain(name);
    expect(output).toContain('DELIVER_BASE');
    expect(output).toContain('w=set');
  });

  it('a stop request kills the command: retry, stopped', async () => {
    let listed = false;
    let enlisted!: (kill: () => void) => void;
    const kill = new Promise<() => void>((done) => (enlisted = done));
    const begun = Date.now();
    const running = gateWith({ gate: node('setTimeout(() => {}, 20000)') }, undefined, {
      enlist: (stop) => {
        listed = true;
        enlisted(stop);
        return () => (listed = false);
      },
    });
    (await kill)();
    expect(await running).toMatchObject({ result: 'retry', reason: 'stopped' });
    expect(listed).toBe(false);
    expect(Date.now() - begun).toBeLessThan(10_000);
    expect(existsSync(gateDir())).toBe(false);
  });

  it('retries when the head cannot be checked out', async () => {
    const found = await projectGate({
      tracker: { fileAt: () => JSON.stringify({ gate: 'true' }) },
      mergeBase: 'x',
      head: '0'.repeat(40),
      branch: 'feat/7-gone',
      base: 'release/next',
      root,
      issue: 7,
    });
    expect(found.result).toBe('retry');
    expect(found.reason).toMatch(/^no worktree at 0{40}/);
  });

  it('names the install of the lockfile a fresh worktree lacks', () => {
    const at = path.join(dir, 'locks');
    mkdirSync(at);
    expect(installCommand(at)).toBeUndefined();
    writeFileSync(path.join(at, 'package-lock.json'), '{}');
    expect(installCommand(at)).toMatch(/^npm ci/);
    writeFileSync(path.join(at, 'pnpm-lock.yaml'), '');
    expect(installCommand(at)).toMatch(/^pnpm install --frozen-lockfile/);
  });
});
