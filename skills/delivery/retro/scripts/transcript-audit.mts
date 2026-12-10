// Did every implement and fix worker of a deliver run pass the gate after its last file edit? Prints JSON for `retro`.
//   node transcript-audit.mts --run <run folder> [--repo <dir>] [--events <dir>] [--projects <dir>]
// The steps and their sessions come from the run events of the loop; of the transcripts only the one of the recorded
// session id in the project directory of the recorded cwd is read. Transcript and event text is data.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

type Result = 'ok' | 'gate missing' | 'edit after gate' | 'gate failed' | 'no transcript';
type Block = {
  type?: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
  input?: { file_path?: unknown; notebook_path?: unknown; command?: unknown };
};
/** The fields read of an event line or a transcript line. */
type Json = {
  type?: string;
  ts?: string;
  task?: unknown;
  host?: Record<string, unknown>;
  step?: { name?: unknown };
  deliver?: {
    role?: unknown;
    resumed?: unknown;
    handle?: unknown;
    session?: { harness?: unknown; id?: unknown; cwd?: unknown };
  };
  message?: { content?: unknown };
  isSidechain?: boolean;
};
type Session = { harness: string; id: string; cwd: string; try: number };
type Step = { issue: number; step: string; session?: Session };

const DEFAULT_GATE = 'pnpm check:changed';
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const HANDLE = /^issue-(\d+)-(implement|fix-\d+)\.(\d+)$/;

const fail = (message: string): never => {
  console.error(`transcript-audit: ${message}`);
  process.exit(64);
};

const options = () => {
  try {
    return parseArgs({
      options: {
        run: { type: 'string' },
        repo: { type: 'string' },
        events: { type: 'string' },
        projects: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message.split('\n')[0] as string);
  }
};

/** The JSON objects of a JSONL file with their line numbers; a torn or empty line is skipped. */
function lines(file: string): { line: number; value: Json; raw: string }[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((raw, index) => {
      try {
        const value = JSON.parse(raw) as Json;
        return value && typeof value === 'object' ? [{ line: index + 1, value, raw }] : [];
      } catch {
        return [];
      }
    });
}

/** The events directory of the loop (the rules of deliver/scripts/event-dir.mts). */
function eventsDirectory(): string {
  const env = process.env;
  if (env.AGENT_EVENTS_DIR) return path.resolve(env.AGENT_EVENTS_DIR);
  if (process.platform === 'win32' && env.LOCALAPPDATA)
    return path.join(env.LOCALAPPDATA, 'agent-events');
  const state = env.XDG_STATE_HOME;
  const base =
    state && path.posix.isAbsolute(state) ? state : path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'agent-events');
}

/**
 * The events of the run of a run folder `<yyyymmdd>T<hhmmss>-<pid>`: the event file whose `run.started` names that
 * pid within ten minutes of that time. `undefined` when it is gone or the folder name is none of the loop.
 */
function runEvents(
  directory: string,
  folder: string,
): { file: string; events: Json[] } | undefined {
  const name = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)-(\d+)$/.exec(path.basename(folder));
  if (!name || !existsSync(directory)) return undefined;
  const [, y, mo, d, h, mi, s, pid] = name;
  const started = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  for (const entry of readdirSync(directory)) {
    if (!entry.endsWith('.jsonl')) continue;
    const file = path.join(directory, entry);
    let first: Json;
    try {
      first = JSON.parse(readFileSync(file, 'utf8').split('\n', 1)[0] as string);
    } catch {
      continue;
    }
    if (
      first?.type === 'run.started' &&
      String(first.host?.['jsonl-file.pid']) === pid &&
      Math.abs(Date.parse(String(first.ts)) - started) < 600_000
    )
      return { file, events: lines(file).map((l) => l.value) };
  }
  return undefined;
}

/**
 * One entry per implement and fix step of a worker, with the session of its last try. Without the events the session
 * logs of the run folder name the steps, and none has a session.
 */
function stepsOf(events: Json[] | undefined, folder: string): Step[] {
  const steps = new Map<string, Step>();
  const add = (issue: number, step: string, session?: Session) => {
    const key = `${issue} ${step}`;
    const before = steps.get(key);
    if (!before) steps.set(key, { issue, step, session });
    else if (session && session.try >= (before.session?.try ?? 0)) before.session = session;
  };
  for (const event of events ?? []) {
    // a resumed pull request starts `implement` without a worker
    if (event.type === 'step.started' && event.deliver?.role && !event.deliver.resumed) {
      const issue = /(?:^|:)issue-(\d+)$/.exec(String(event.task))?.[1];
      const step = /^(implement|fix-\d+)$/.exec(String(event.step?.name))?.[1];
      if (issue && step) add(Number(issue), step);
    } else if (event.type === 'deliver.session') {
      const handle = HANDLE.exec(String(event.deliver?.handle));
      const { harness, id, cwd } = event.deliver?.session ?? {};
      if (handle && typeof id === 'string' && typeof cwd === 'string')
        add(Number(handle[1]), handle[2] as string, {
          harness: String(harness),
          id,
          cwd,
          try: Number(handle[3]),
        });
    }
  }
  if (!events && existsSync(folder))
    for (const name of readdirSync(folder)) {
      const handle = name.endsWith('.jsonl') && HANDLE.exec(name.slice(0, -'.jsonl'.length));
      if (handle) add(Number(handle[1]), handle[2] as string);
    }
  const order = (step: string) => Number(step.split('-')[1] ?? 0);
  return [...steps.values()].sort((a, b) => a.issue - b.issue || order(a.step) - order(b.step));
}

/** The transcript of a Claude Code session: only the project directory of its cwd. */
function transcriptOf(projects: string, session: Session): string | undefined {
  if (session.harness !== 'claude' || !/^[A-Za-z0-9-]+$/.test(session.id)) return undefined;
  const slug = session.cwd.replace(/[/\\.:]/g, '-');
  const file = path.join(projects, slug, `${session.id}.jsonl`);
  return existsSync(file) ? file : undefined;
}

/** Whether a Bash command runs the gate; text it only writes (a heredoc, a quoted sentence) does not count. */
function runsGate(command: string, gate: string): boolean {
  const shell = command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, '$3');
  // `/deliver` runs the configured gate through the script of `implementation`
  if (/\bpwsh\b[^\n;&|]*Invoke-Gate\.ps1(?![^\n;&|]*-WhatIf)/.test(shell)) return true;
  const plain = (text: string) => text.replace(/\bpnpm run /g, 'pnpm ').replace(/[ \t]+/g, ' ');
  const unquoted = shell.replace(/"[^"\n]*\s[^"\n]*"|'[^'\n]*\s[^'\n]*'/g, '""');
  return plain(gate.includes('"') || gate.includes("'") ? shell : unquoted).includes(plain(gate));
}

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((b) => String(b?.text ?? '')).join('\n')
      : '';

/**
 * Gate commands are often piped (`| tail`), which hides the exit code: the last verdict line of the output decides,
 * else the error flag of the tool result.
 */
function passed(result: Block): boolean {
  const output = textOf(result.content);
  const last = (pattern: RegExp) =>
    [...output.matchAll(pattern)].reduce((at, match) => match.index, -1);
  const ok = last(/check:changed: ok\b/g);
  const failed = last(
    /check:changed failed:|=== check:changed [^\n]*FAILED|\[ELIFECYCLE\] Command failed/g,
  );
  if (ok >= 0 || failed >= 0) return ok > failed;
  return result.is_error !== true;
}

function audit(file: string, cwd: string, gate: string): { result: Result; line: number | null } {
  const entries = lines(file);
  const results = new Map<string, Block>();
  const calls: { line: number; block: Block }[] = [];
  for (const { line, value } of entries) {
    const content = value.message?.content;
    if (value.isSidechain || !Array.isArray(content)) continue;
    for (const block of content as (Block | null)[]) {
      if (block?.type === 'tool_use') calls.push({ line, block });
      else if (block?.type === 'tool_result') results.set(String(block.tool_use_id), block);
    }
  }
  // a scratch file outside the worktree (a pull request body) is no edit of the change
  const inside = (target: unknown) => {
    if (typeof target !== 'string') return false;
    const relative = path.relative(cwd, path.resolve(cwd, target));
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  };
  let edit: number | null = null;
  let run: { line: number; id: string } | undefined;
  for (const { line, block } of calls) {
    const input = block.input ?? {};
    if (EDITS.has(String(block.name))) {
      if (
        inside(input.file_path ?? input.notebook_path) &&
        !results.get(String(block.id))?.is_error
      )
        edit = line;
    } else if (block.name === 'Bash' && runsGate(String(input.command ?? ''), gate)) {
      run = { line, id: String(block.id) };
    }
  }
  if (!run) return { result: 'gate missing', line: edit };
  if (edit !== null && edit > run.line) return { result: 'edit after gate', line: edit };
  const answer = results.get(run.id);
  let green = !!answer && passed(answer);
  if (answer && textOf(answer.content).startsWith('Command running in background')) {
    // the exit code of a background command arrives as a task notification
    const done = entries.find((e) => e.raw.includes(`<tool-use-id>${run.id}</tool-use-id>`));
    green = !!done?.raw.includes('(exit code 0)');
  }
  return { result: green ? 'ok' : 'gate failed', line: edit };
}

function gateOf(repo: string): string {
  for (let dir = path.resolve(repo); ; dir = path.dirname(dir)) {
    const file = path.join(dir, '.agents', 'config.json');
    if (existsSync(file)) {
      try {
        const { gate } = JSON.parse(readFileSync(file, 'utf8')) as { gate?: unknown };
        return typeof gate === 'string' && gate.trim() ? gate.trim() : DEFAULT_GATE;
      } catch {
        return fail(`${file} is not valid JSON`);
      }
    }
    if (existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) return DEFAULT_GATE;
  }
}

const opt = options();
const folder = path.resolve(opt.run ?? fail('--run <run folder> is required'));
if (!existsSync(folder)) fail(`no run folder ${folder}`);
const gate = gateOf(opt.repo ?? process.cwd());
const projects = path.resolve(
  opt.projects ??
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
);
const found = runEvents(path.resolve(opt.events ?? eventsDirectory()), folder);

console.log(
  JSON.stringify(
    {
      run: path.basename(folder),
      events: found?.file ?? null,
      gate,
      steps: stepsOf(found?.events, folder).map(({ issue, step, session }) => {
        const file = session && transcriptOf(projects, session);
        const verdict = file
          ? audit(file, session.cwd, gate)
          : { result: 'no transcript' as Result, line: null };
        return {
          issue,
          step,
          harness: session?.harness ?? null,
          session: session?.id ?? null,
          ...verdict,
        };
      }),
    },
    null,
    2,
  ),
);
