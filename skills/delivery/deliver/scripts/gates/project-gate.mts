// The project gate (references/gates.md, #1652): after every implement and fix step the executor runs the `gate`
// command of `.agents/config.json`, read at the merge base, in a worktree of its own at the pushed head, with
// `DELIVER_BASE` set to the base of the loop. The worker cannot write that worktree, and it works on every host.
// `pass`: the command exited 0, or the repository has no gate (`evidence.skipped`); `fail` with `evidence.output`: the
// command (or the install of the dependencies) failed or ran past the timeout (reason `timeout`); `fail` without it: the
// config is invalid; `retry`: the worktree could not be made.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ensureBuildCache } from '../build-cache.mts';
import { ConfigError, projectConfigAt } from '../project-config.mts';
import { worktreePath } from '../worktrees.mts';
import type { GateResult } from './result.mts';

/** How long the install and the gate command may run together. */
export const GATE_TIMEOUT_MS = 15 * 60_000;
/** The tail of the output that goes into the findings of a red gate. */
export const OUTPUT_MAX = 20_000;

export type ProjectGateInput = {
  /** Reads `.agents/config.json` at the merge base. */
  tracker: { fileAt(sha: string, file: string): string | undefined };
  /** The merge base of the pull request, where the command is read. */
  mergeBase: string;
  /** The pushed head that is judged. */
  head: string;
  /** The branch of the pull request: fetched, so the head is known locally. */
  branch: string;
  /** The base of the loop: `DELIVER_BASE`. */
  base: string;
  /** The checkout; the worktree is `.worktrees/wt-<issue>-gate`. */
  root: string;
  issue: number;
  timeoutMs?: number;
};

export type CommandRun = { code: number | null; output: string; timedOut: boolean };

/** The install of the dependencies a fresh worktree lacks, by its lockfile; none: nothing to install. */
export function installCommand(dir: string): string | undefined {
  if (existsSync(path.join(dir, 'pnpm-lock.yaml')))
    return 'pnpm install --frozen-lockfile --prefer-offline';
  if (existsSync(path.join(dir, 'package-lock.json')))
    return 'npm ci --prefer-offline --no-audit --no-fund';
  if (existsSync(path.join(dir, 'yarn.lock'))) return 'yarn install --frozen-lockfile';
  return undefined;
}

/** Stops the command and every process it started. */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

/** Runs `command` in a shell in `cwd`; past `timeoutMs` it is killed with its children (`timedOut`). */
export function runCommand(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<CommandRun> {
  return new Promise((resolve) => {
    let output = '';
    let timedOut = false;
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-4 * OUTPUT_MAX);
    };
    const child = spawn(command, {
      cwd,
      env,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // its own process group: a timeout kills the children of the shell too
      detached: process.platform !== 'win32',
    });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    const done = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, output, timedOut });
    };
    child.on('error', (error) => {
      output += `\n${error.message}`;
      done(null);
    });
    child.on('close', (code) => done(code));
  });
}

const tail = (text: string): string =>
  text.length > OUTPUT_MAX ? `…${text.slice(-OUTPUT_MAX)}` : text;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The command of the `gate` key, or `undefined` when the repository has none (missing, `false` or empty). */
export function gateCommand(
  tracker: ProjectGateInput['tracker'],
  mergeBase: string,
): string | undefined {
  const gate = projectConfigAt(tracker, mergeBase).gate;
  return typeof gate === 'string' && gate.trim() ? gate.trim() : undefined;
}

/** The gate of the repository at the pushed head. Never throws. */
export async function projectGate(input: ProjectGateInput): Promise<GateResult> {
  let command: string | undefined;
  try {
    command = gateCommand(input.tracker, input.mergeBase);
  } catch (error) {
    const reason =
      error instanceof ConfigError
        ? error.message
        : `.agents/config.json not read: ${String((error as Error)?.message ?? error).split('\n')[0]}`;
    return { result: error instanceof ConfigError ? 'fail' : 'retry', reason, evidence: {} };
  }
  if (!command)
    return { result: 'pass', reason: 'skipped: no gate configured', evidence: { skipped: true } };
  const { root, head, branch, base, issue } = input;
  const dir = worktreePath(root, `${issue}-gate`);
  const drop = () => {
    try {
      git(root, 'worktree', 'remove', '--force', dir);
    } catch {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  try {
    try {
      git(root, 'fetch', '--quiet', 'origin', base, branch);
    } catch {
      // a head known locally is enough
    }
    if (existsSync(dir)) drop();
    git(root, 'worktree', 'add', '--quiet', '--detach', dir, head);
  } catch (error) {
    const text = String((error as { stderr?: string }).stderr || (error as Error).message);
    const reason = `no worktree at ${head}: ${text.trim().split('\n')[0]}`;
    return { result: 'retry', reason, evidence: { error: reason } };
  }
  try {
    ensureBuildCache(() => {});
    const env = { ...process.env, DELIVER_BASE: base };
    const budget = input.timeoutMs ?? GATE_TIMEOUT_MS;
    const begun = Date.now();
    const install = installCommand(dir);
    const steps = install ? [{ name: 'install', command: install }] : [];
    steps.push({ name: 'gate', command });
    for (const step of steps) {
      const left = Math.max(1, budget - (Date.now() - begun));
      const ran = await runCommand(step.command, dir, env, left);
      const evidence = {
        command: step.command,
        step: step.name,
        code: ran.code,
        output: tail(ran.output),
        head,
      };
      if (ran.timedOut)
        return { result: 'fail', reason: 'timeout', evidence: { ...evidence, timedOut: true } };
      if (ran.code !== 0)
        return {
          result: 'fail',
          reason: `${step.name === 'install' ? 'install' : 'gate'} failed (exit ${ran.code})`,
          evidence,
        };
    }
    return { result: 'pass', reason: `gate passed at ${head}`, evidence: { command, head } };
  } finally {
    drop();
  }
}
