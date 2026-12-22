// GitHub Copilot CLI: `~/.copilot/session-state/<session>/events.jsonl` (`COPILOT_HOME` moves `~/.copilot`). The main
// agent and its subagents share the file; an event of a subagent carries its `agentId`.
import { existsSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Call } from '../skill-chain.mts';
import { type Harness, type Query, rows, type Transcript } from './index.mts';

type Row = {
  type?: string;
  agentId?: unknown;
  timestamp?: unknown;
  data?: {
    context?: { cwd?: unknown };
    name?: unknown;
    toolCallId?: unknown;
    toolName?: unknown;
    arguments?: unknown;
    success?: unknown;
    result?: { content?: unknown } | null;
    fileEdits?: unknown;
  };
};

/** The tools that load a skill, by the name Claude Code has for them. */
const TOOLS: Record<string, string> = { view: 'Read', bash: 'Bash', powershell: 'PowerShell' };
const PATCHED = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;

/** The files a finished call changed: what the client recorded, else (older versions) what the call asked for. */
function editsOf(tool: string, input: unknown, recorded: unknown): string[] {
  if (Array.isArray(recorded))
    return recorded.flatMap((edit: { path?: unknown } | null) =>
      typeof edit?.path === 'string' ? [edit.path] : [],
    );
  if (tool === 'apply_patch' && typeof input === 'string')
    return [...input.matchAll(PATCHED)].map((match) => match[1]!.trim());
  const file = (input as { path?: unknown } | null)?.path;
  return (tool === 'edit' || tool === 'create') && typeof file === 'string' ? [file] : [];
}

function transcripts(file: string, session: string, inside: Query['inside']): Transcript[] {
  let cwd: string | undefined;
  const agents = new Map<string | null, Transcript>();
  const started = new Map<string, { tool: string; input: unknown; by: string | null }>();
  for (const { type, agentId, timestamp, data } of rows<Row>(file)) {
    if (type === 'session.start' && typeof data?.context?.cwd === 'string') {
      cwd = data.context.cwd;
      if (!inside(cwd)) return [];
    }
    if (!cwd || !data) continue;
    const directory = cwd;
    const agent = typeof agentId === 'string' ? agentId : null;
    let one = agents.get(agent);
    if (!one) {
      one = {
        session,
        agent,
        parent: null,
        spawnedBy: null,
        cwd,
        started: String(timestamp),
        acts: [],
      };
      agents.set(agent, one);
    }
    if (type === 'skill.invoked' || type === 'skill.invoked_ref') {
      // written only for a skill that was found, whether the agent or the user asked for it
      const call: Call = { name: 'Skill', input: { skill: data.name }, failed: false, output: '' };
      one.acts.push({ call });
    } else if (type === 'tool.execution_start') {
      const tool = String(data.toolName);
      started.set(String(data.toolCallId), { tool, input: data.arguments, by: agent });
      if (tool === 'task') one.acts.push({ spawn: String(data.toolCallId) });
    } else if (type === 'subagent.started' && agent !== null) {
      one.spawnedBy = String(data.toolCallId);
      one.parent = started.get(one.spawnedBy)?.by ?? null;
    } else if (type === 'tool.execution_complete') {
      const start = started.get(String(data.toolCallId));
      if (!start || data.success !== true) continue;
      for (const target of editsOf(start.tool, start.input, data.fileEdits))
        one.acts.push({ edit: path.resolve(directory, target) });
      const name = TOOLS[start.tool];
      if (!name) continue;
      const input = (start.input ?? {}) as { path?: unknown; command?: unknown };
      one.acts.push({
        call: {
          name,
          input: { file_path: input.path, command: input.command },
          failed: false,
          output: String(data.result?.content ?? ''),
        },
      });
    }
  }
  return [...agents.values()];
}

export const copilot: Harness = {
  name: 'copilot',
  home: () =>
    path.join(process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot'), 'session-state'),
  read(home, { inside, since, session }: Query) {
    if (!existsSync(home)) return [];
    return readdirSync(home).flatMap((id) => {
      const file = path.join(home, id, 'events.jsonl');
      if ((session && id !== session) || !existsSync(file) || statSync(file).mtimeMs < since)
        return [];
      return transcripts(file, id, inside);
    });
  },
};
