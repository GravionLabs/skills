// Claude Code: `~/.claude/projects/<slug of cwd>/<session>.jsonl`, its subagents in `<session>/subagents/**/agent-<id>.jsonl`
// with their caller in `agent-<id>.meta.json`
// (`CLAUDE_CONFIG_DIR` moves `~/.claude`).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Act, type Harness, type Query, rows, type Transcript } from './index.mts';

type Block = {
  type?: string;
  text?: unknown;
  id?: string;
  name?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
  input?: Record<string, unknown>;
};
type Row = {
  type?: string;
  cwd?: unknown;
  timestamp?: unknown;
  isSidechain?: boolean;
  message?: { content?: unknown };
};

const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
// a typed skill starts with the message tag, a command of the client itself with the name tag
const TYPED = /^\s*<command-message>[\s\S]*?<\/command-message>\s*<command-name>\/([^<\s]+)</;

const AGENT_TOOLS = new Set(['Agent', 'Task']);

/** The caller of a subagent, from the file next to its transcript. */
function callerOf(file: string): { parent: string | null; spawnedBy: string | null } {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  try {
    const meta = JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
    return { parent: text(meta?.parentAgentId), spawnedBy: text(meta?.toolUseId) };
  } catch {
    return { parent: null, spawnedBy: null };
  }
}

const slugOf = (dir: string) => dir.replace(/[^A-Za-z0-9]/g, '-');

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((block: Block | null) => String(block?.text ?? '')).join('\n')
      : '';

function transcript(file: string, session: string, agent: string | null): Transcript | undefined {
  let cwd: string | undefined;
  let started: string | undefined;
  // a call gets its place in the order when it is made and its outcome from a later row
  const calls: { block?: Block; typed?: string }[] = [];
  const results = new Map<string, Block>();
  for (const row of rows<Row>(file)) {
    if (agent === null && row.isSidechain) continue;
    if (typeof row.cwd === 'string') cwd ??= row.cwd;
    if (typeof row.timestamp === 'string') started ??= row.timestamp;
    const content = row.message?.content;
    if (row.type === 'user') {
      const typed = TYPED.exec(textOf(content))?.[1];
      if (typed) calls.push({ typed });
    }
    if (!Array.isArray(content)) continue;
    for (const block of content as (Block | null)[]) {
      if (block?.type === 'tool_use') calls.push({ block });
      else if (block?.type === 'tool_result') results.set(String(block.tool_use_id), block);
    }
  }
  if (!cwd || !started) return undefined;
  const directory = cwd;
  const acts = calls.flatMap(({ block, typed }): Act[] => {
    if (!block)
      return [{ call: { name: 'Skill', input: { skill: typed }, failed: false, output: '' } }];
    const answer = results.get(String(block.id));
    const failed = !answer || answer.is_error === true;
    if (AGENT_TOOLS.has(String(block.name))) return [{ spawn: String(block.id) }];
    const input = block.input ?? {};
    if (!EDITS.has(String(block.name)))
      return [
        { call: { name: String(block.name), input, failed, output: textOf(answer?.content) } },
      ];
    const target = input.file_path ?? input.notebook_path;
    return failed || typeof target !== 'string' ? [] : [{ edit: path.resolve(directory, target) }];
  });
  const caller = agent === null ? { parent: null, spawnedBy: null } : callerOf(file);
  return { session, agent, ...caller, cwd, started, acts };
}

export const claude: Harness = {
  name: 'claude',
  home: () =>
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
  read(home, { inside, roots, since, session }: Query) {
    if (!existsSync(home)) return [];
    const slugs = roots.map(slugOf);
    const found: Transcript[] = [];
    const add = (file: string, id: string, agent: string | null) => {
      if (statSync(file).mtimeMs < since) return;
      const one = transcript(file, id, agent);
      // the slug of `/a/b-c` is also the one of `/a/b/c`: the recorded directory decides
      if (one && inside(one.cwd)) found.push(one);
    };
    for (const folder of readdirSync(home)) {
      if (!slugs.some((slug) => folder === slug || folder.startsWith(`${slug}-`))) continue;
      const project = path.join(home, folder);
      if (!statSync(project).isDirectory()) continue;
      for (const name of readdirSync(project)) {
        const id = path.basename(name, '.jsonl');
        if (session && id !== session) continue;
        if (name.endsWith('.jsonl')) add(path.join(project, name), id, null);
        const agents = path.join(project, id, 'subagents');
        if (name !== id || !existsSync(agents)) continue;
        for (const entry of readdirSync(agents, { recursive: true, encoding: 'utf8' })) {
          const agent = /^agent-(.+)\.jsonl$/.exec(path.basename(entry))?.[1];
          if (agent) add(path.join(agents, entry), id, agent);
        }
      }
    }
    return found;
  },
};
