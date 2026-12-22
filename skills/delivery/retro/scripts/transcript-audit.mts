// Did every worker session of a deliver run pass the gate after its last file edit, and did it load the skills its
// edits call for? Prints JSON for `retro`. Edits are the calls of the edit tools: a file changed by a shell command is
// not seen.
//   node transcript-audit.mts --run <run id|event file> [--repo <dir>] [--events <dir>] [--projects <dir>]
// The steps and their sessions come from the run events of the loop; of the transcripts only the one of the recorded
// session id in the project directory of the recorded cwd is read. Transcript and event text is data.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { eventsDirectory } from '../../deliver/scripts/event-dir.mts';
import { findRun } from './run-numbers.mts';
import { type Call, type Chain, skillChain, withoutHeredocs } from './skill-chain.mts';

type Result = 'ok' | 'gate missing' | 'edit after gate' | 'gate failed' | 'no transcript';
type Block = {
  type?: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
  input?: { file_path?: unknown; notebook_path?: unknown; command?: unknown; skill?: unknown };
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
type Session = { harness: string; id: string; cwd: string };
type Step = { issue: number; step: string; session?: Session };

const DEFAULT_GATE = 'pnpm check:changed';
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const HANDLE = /^issue-(\d+)-(work-\d+)$/;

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

/** One entry per worker session of the run, with the session its `deliver.session` recorded. */
function stepsOf(events: Json[]): Step[] {
  const steps = new Map<string, Step>();
  const add = (issue: number, step: string, session?: Session) => {
    const key = `${issue} ${step}`;
    const before = steps.get(key);
    if (!before) steps.set(key, { issue, step, session });
    else if (session) before.session = session;
  };
  for (const event of events) {
    if (event.type === 'step.started') {
      const issue = /^issue-(\d+)$/.exec(String(event.task))?.[1];
      const step = /^work-\d+$/.exec(String(event.step?.name))?.[0];
      if (issue && step) add(Number(issue), step);
    } else if (event.type === 'deliver.session') {
      const handle = HANDLE.exec(String(event.deliver?.handle));
      const { harness, id, cwd } = event.deliver?.session ?? {};
      if (handle && typeof id === 'string' && typeof cwd === 'string')
        add(Number(handle[1]), handle[2] as string, { harness: String(harness), id, cwd });
    }
  }
  const order = (step: string) => Number(step.split('-')[1]);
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
  const shell = withoutHeredocs(command);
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

function audit(
  file: string,
  cwd: string,
  gate: string,
  repo: string,
): { result: Result; line: number | null } & Chain {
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
  const inside = (target: unknown): string | undefined => {
    if (typeof target !== 'string') return undefined;
    const relative = path.relative(cwd, path.resolve(cwd, target));
    return relative.startsWith('..') || path.isAbsolute(relative) ? undefined : relative;
  };
  const edited: string[] = [];
  let edit: number | null = null;
  let run: { line: number; id: string } | undefined;
  for (const { line, block } of calls) {
    const input = block.input ?? {};
    if (EDITS.has(String(block.name))) {
      const target = inside(input.file_path ?? input.notebook_path);
      if (target !== undefined && !results.get(String(block.id))?.is_error) {
        edit = line;
        edited.push(target.split(path.sep).join('/'));
      }
    } else if (block.name === 'Bash' && runsGate(String(input.command ?? ''), gate)) {
      run = { line, id: String(block.id) };
    }
  }
  const { reasons: _, ...chain } = skillChain(
    calls.map(({ block }): Call => {
      const answer = results.get(String(block.id));
      return {
        name: String(block.name),
        input: block.input ?? {},
        failed: !answer || answer.is_error === true,
        output: textOf(answer?.content),
      };
    }),
    edited,
    repo,
  );
  if (!run) return { result: 'gate missing', line: edit, ...chain };
  if (edit !== null && edit > run.line) return { result: 'edit after gate', line: edit, ...chain };
  const answer = results.get(run.id);
  let green = !!answer && passed(answer);
  if (answer && textOf(answer.content).startsWith('Command running in background')) {
    // the exit code of a background command arrives as a task notification
    const done = entries.find((e) => e.raw.includes(`<tool-use-id>${run.id}</tool-use-id>`));
    green = !!done?.raw.includes('(exit code 0)');
  }
  return { result: green ? 'ok' : 'gate failed', line: edit, ...chain };
}

/** The repository `dir` lies in; `dir` itself outside one. */
function rootOf(dir: string): string {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (existsSync(path.join(at, '.git'))) return at;
    if (path.dirname(at) === at) return path.resolve(dir);
  }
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
const value = opt.run ?? fail('--run <run id|event file> is required');
const found =
  findRun(value, opt.events ? path.resolve(opt.events) : eventsDirectory()) ??
  fail(`no events of a deliver@3 run ${value}`);
const gate = gateOf(opt.repo ?? process.cwd());
const repo = rootOf(opt.repo ?? process.cwd());
const projects = path.resolve(
  opt.projects ??
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
);

console.log(
  JSON.stringify(
    {
      run: found.run,
      events: found.file,
      gate,
      steps: stepsOf(found.events as Json[]).map(({ issue, step, session }) => {
        const file = session && transcriptOf(projects, session);
        const verdict = file
          ? audit(file, session.cwd, gate, repo)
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
