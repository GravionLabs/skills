// The seam between a session of the loop and the agent CLI that runs it (#1769). A harness is one object: its
// command line and how its output is read. Only the files of this folder name a harness; `session.mts` takes the
// object, never a name.
import { claude } from './claude.mts';

/** What a session asks of the harness: the command line is built from it, never read from a repository. */
export type SessionCommand = {
  /** One argument of the argv, never part of a shell string. */
  prompt: string;
  /** Undefined: the default of the harness. */
  model?: string;
  /** Undefined: the default of the harness. */
  effort?: string;
  /** The content of a JSON schema the result must match, for a harness that checks one. */
  schema?: string;
  /** Shell command prefixes (`git push`) the session may not run. */
  deny?: string[];
};

/** What one line of output tells. */
export type OutputLine = {
  /** The id of the session, as soon as the harness names it. */
  sessionId?: string;
  /** The end of the session: the result it returned, or the error the harness reported. */
  final?: { content: string } | { error: string };
};

/** One readable line of a session for the console (#1772): a line of its text, or a tool call. */
export type Shown = { text: string; tool?: boolean };

export type Harness = {
  /** The name of the transcript's tool, for a reader of the run. */
  name: string;
  command(input: SessionCommand): string[];
  read(line: string): OutputLine;
  /** The readable lines of one output line; none for a line that holds nothing to show. */
  show(line: string): Shown[];
};

/** The harness of every session of the loop: there is one. */
export const DEFAULT_HARNESS: Harness = claude;
