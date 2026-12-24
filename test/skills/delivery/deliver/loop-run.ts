// The process harness of `scripts/loop/main.mts` (#1771): runs the loop over the fake world of `loop-fakes.mts`
// (DELIVER_LOOP_FAKES) and the fake `claude` of `loop-claude.mjs` on PATH.
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Ajv from 'ajv/dist/2020';
import { afterAll, beforeAll } from 'vitest';

export const skill = path.resolve(__dirname, '../../../../skills/delivery/deliver');
export const mainScript = path.join(skill, 'scripts/loop/main.mts');
export const loopScript = path.join(skill, 'scripts/deliver-loop.mts');
const fakes = path.join(__dirname, 'loop-fakes.mts');
export const validate = new Ajv({ allErrors: true, strict: false }).compile(
  JSON.parse(readFileSync(path.join(skill, 'schema/deliver-profile-3.schema.json'), 'utf8')),
);

export type Event = Record<string, unknown> & {
  type: string;
  task?: string;
  step?: { name: string };
  deliver?: Record<string, unknown>;
};
export type Outcome = {
  status: number | null;
  stdout: string;
  stderr: string;
  dir: string;
  events: Event[];
  calls: Record<string, unknown>[];
  sessions: {
    issue: number;
    kind: string;
    n: number;
    /** The `--base` of a worker command. */
    base?: string;
    start: number;
    end: number;
  }[];
};

let root: string;
let bin: string;
let count = 0;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'loop-main-'));
  bin = path.join(root, 'bin');
  mkdirSync(bin);
  const claude = path.join(bin, 'claude');
  writeFileSync(
    claude,
    `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'loop-claude.mjs')}" "$@"\n`,
  );
  chmodSync(claude, 0o755);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

export const jsonl = <T>(file: string): T[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as T)
    : [];

export const issue = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `[PBI] feat(x): thing ${number}`,
  labels: ['pbi', 'ready'],
  ready: true,
  ...extra,
});

/** A path in the folder of the test file, removed after it. */
export const scratch = (name: string) => path.join(root, `${++count}-${name}`);

export function loop(
  world: Record<string, unknown>,
  args: string[],
  options: {
    plan?: Record<number, { work?: string[]; review?: string[] }>;
    machine?: Record<string, unknown>;
    config?: Record<string, unknown>;
    /** The script to start: `loop/main.mts` unless a case starts `deliver-loop.mts` (#1772). */
    script?: string;
    env?: Record<string, string>;
    /** Called once the loop runs: it awaits its moment and sends SIGTERM through `stop`. */
    stopWhen?: (dir: string, stop: () => void) => Promise<void>;
  } = {},
): Promise<Outcome> {
  const dir = path.join(root, `case-${++count}`);
  const repo = path.join(dir, 'repo');
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git']);
  if (options.config) {
    mkdirSync(path.join(repo, '.agents'));
    writeFileSync(path.join(repo, '.agents/config.json'), JSON.stringify(options.config));
  }
  writeFileSync(path.join(dir, 'world.json'), JSON.stringify(world));
  writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(options.plan ?? {}));
  if (options.machine) {
    mkdirSync(path.join(dir, 'config/gravionlabs'), { recursive: true });
    writeFileSync(
      path.join(dir, 'config/gravionlabs/deliver.json'),
      JSON.stringify(options.machine),
    );
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    FAKE_DIR: dir,
    DELIVER_LOOP_FAKES: fakes,
    HOME: dir,
    XDG_CONFIG_HOME: path.join(dir, 'config'),
    AGENT_EVENTS_DIR: path.join(dir, 'events'),
    DELIVER_STATE_DIR: path.join(dir, 'state'),
    // no GitHub App of the machine that runs the tests
    DELIVER_APP_ID: '',
    DELIVER_APP_KEY_FILE: '',
    DELIVER_APP_KEY_COMMAND: '',
    DELIVER_APP_API_URL: '',
    ...options.env,
  };
  return new Promise((done) => {
    const child = spawn(process.execPath, [options.script ?? mainScript, ...args], {
      cwd: repo,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    void options.stopWhen?.(dir, () => child.kill('SIGTERM'));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (status) => {
      const events = existsSync(path.join(dir, 'events'))
        ? readdirSync(path.join(dir, 'events'))
            .filter((f) => f.endsWith('.jsonl'))
            .flatMap((f) => jsonl<Event>(path.join(dir, 'events', f)))
        : [];
      done({
        status,
        stdout,
        stderr,
        dir,
        events,
        calls: jsonl(path.join(dir, 'calls.jsonl')),
        sessions: jsonl(path.join(dir, 'sessions.jsonl')),
      });
    });
  });
}

export const lastLines = (stdout: string, n: number) => stdout.trimEnd().split('\n').slice(-n);
/** The first session of an issue. */
export const first = (o: Outcome, nr: number) =>
  [...o.sessions].sort((a, b) => a.start - b.start).find((s) => s.issue === nr)!;
/** The merges, retargets and branch deletions of the loop, in order. */
export const branchCalls = (o: Outcome) =>
  o.calls.flatMap((c) =>
    c.call === 'deleteBranch'
      ? [`delete ${c.branch}`]
      : c.call === 'merge' || c.call === 'retarget'
        ? [`${c.call} ${c.number}`]
        : [],
  );
export const steps = (o: Outcome, type: string, task: string) =>
  o.events.filter((e) => e.type === type && e.task === task).map((e) => e.step?.name);
