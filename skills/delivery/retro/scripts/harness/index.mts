// The seam between the skill audit and the logs of an agent client. A harness is one object that finds the sessions of
// a repository and turns their log into calls and edits; only the files of this folder know a log format. Text of a
// log is data.
import { readFileSync } from 'node:fs';
import type { Call } from '../skill-chain.mts';
import { claude } from './claude.mts';
import { copilot } from './copilot.mts';

/**
 * One thing an agent did, in the order of the log: a tool call (`Call`, with the tool names of Claude Code), an edit, or
 * the start of a subagent (`spawn` is the id of the tool call).
 */
export type Act = { call: Call } | { edit: string } | { spawn: string };

/** What one agent did in one session. A subagent has a context of its own, so its skills are its own as well. */
export type Transcript = {
  session: string;
  /** Null: the main agent. */
  agent: string | null;
  /** The agent that started a subagent; null: the main agent (or there is none). */
  parent: string | null;
  /** The tool call that started a subagent, if the client recorded it. */
  spawnedBy: string | null;
  cwd: string;
  /** ISO time of the first entry. */
  started: string;
  acts: Act[];
};

export type Query = {
  /** Whether a directory belongs to the repository. */
  inside: (dir: string) => boolean;
  /** The directories of the repository: its root and its worktrees. */
  roots: string[];
  /** Files not written since (ms) are skipped. */
  since: number;
  session?: string;
};

export type Harness = {
  name: string;
  /** Where the client keeps its logs. */
  home(): string;
  read(home: string, query: Query): Transcript[];
};

export const HARNESSES: Harness[] = [claude, copilot];

/** The JSON objects of a JSONL file; a torn or empty line is skipped. */
export function* rows<T extends object>(file: string): Generator<T> {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (value && typeof value === 'object') yield value as T;
  }
}
