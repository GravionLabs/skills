// The console of the new loop (#1772): status lines with the time and a colour, the progress bar when an issue starts,
// and the live lines of every session (its text, one dimmed line per tool call). Colour only on a terminal and
// without NO_COLOR; `loop.log` of the run folder gets the same lines without colour.
import { appendFileSync } from 'node:fs';
import { progressLine } from '../progress-bar.mts';
import type { Shown } from './harness/index.mts';
import type { ReviewVerdict, WorkerResult } from './results.mts';

export type Tone = 'ok' | 'bad' | 'warn' | 'info' | 'dim' | 'bold';

const CODES: Record<Tone, string> = {
  ok: '32',
  bad: '31',
  warn: '33',
  info: '36',
  dim: '2',
  bold: '1',
};

/** Colour when the stream is a terminal and NO_COLOR is not set (no-color.org: present and not empty). */
export function colourOn(stream: { isTTY?: boolean }, env: NodeJS.ProcessEnv): boolean {
  return Boolean(stream.isTTY) && !env.NO_COLOR;
}

export const paint = (text: string, tone: Tone | undefined, on: boolean): string =>
  on && tone ? `\x1b[${CODES[tone]}m${text}\x1b[0m` : text;

// CSI (`ESC [ … final`), OSC (`ESC ] … BEL` or `ESC \\`), DCS/SOS/PM/APC strings, other two-byte escapes, their C1
// forms, and every other control character but tab and newline.
const CONTROL =
  /\x1b\[[0-?]*[ -/]*[@-~]|\x9b[0-?]*[ -/]*[@-~]|(?:\x1b[\]PX^_]|[\x90\x98\x9d\x9e\x9f])[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|\x1b[ -/]*[0-~]?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** Text of a session without escape sequences and control characters: it cannot move the cursor or retitle the terminal. */
export const stripControl = (text: string): string => text.replace(CONTROL, '');

/** `HH:MM:SS` of the local clock. */
export const timeOf = (date: Date): string => date.toTimeString().slice(0, 8);

/**
 * `#<nr> waits for <blocker>: <reason>` when the reason names an issue, else `#<nr> waits: <reason>`. An issue of
 * `repo` itself is named `#<n>`.
 */
export function waitLine(nr: number, reason: string, repo: string): string {
  const own = reason.replaceAll(`${repo}#`, '#');
  const blocker = /(?:^|\s)((?:[\w.-]+\/[\w.-]+)?#\d+)/.exec(own)?.[1];
  return blocker ? `#${nr} waits for ${blocker}: ${own}` : `#${nr} waits: ${own}`;
}

export type Console = {
  /** A status line: the time, then the text. */
  log(text: string, tone?: Tone): void;
  /** A line of a running session of issue `nr`, indented below the status lines. */
  session(nr: number, line: Shown): void;
  /** The progress bar of the run: issue `x` of `y` begins. */
  progress(x: number, y: number): void;
  /** A line without the time (the summary). */
  say(text: string, tone?: Tone): void;
};

export function createConsole(input: {
  print: (line: string) => void;
  colour: boolean;
  /** The plain lines go here too, when given. */
  logFile?: string;
  width?: number;
  now?: () => Date;
}): Console {
  const { print, colour, logFile, width = 80, now = () => new Date() } = input;
  // Every line is stripped before its colour: a worker's question, a blocked reason or the summary carry session text.
  const say = (raw: string, tone?: Tone) => {
    const text = stripControl(raw);
    print(paint(text, tone, colour));
    if (!logFile) return;
    try {
      appendFileSync(logFile, `${text}\n`);
    } catch {
      // the log of the run must not stop it
    }
  };
  return {
    say,
    log: (text, tone) => say(`${timeOf(now())} ${text}`, tone),
    session: (nr, line) => say(`  #${nr} ${line.text}`, line.tool ? 'dim' : undefined),
    progress: (x, y) => say(progressLine(x, y, width), 'info'),
  };
}

/** The result line of a finished session and its tone: the PR or question of a worker, the verdict of a review. */
export function resultLine(
  step: { kind: 'work' | 'review'; issue: number; n: number },
  result: { ok: true; value: unknown } | { ok: false; cause: string; detail: string },
): { text: string; tone: Tone } {
  const head = `#${step.issue} ${step.kind}-${step.n}`;
  if (!result.ok)
    return {
      text: `${head} ended without a result: ${result.cause}: ${stripControl(result.detail)}`.slice(
        0,
        300,
      ),
      tone: result.cause === 'stopped' ? 'dim' : 'bad',
    };
  if (step.kind === 'review') {
    const { verdict, findings, unmet } = result.value as ReviewVerdict;
    return verdict === 'approve'
      ? { text: `${head}: approve`, tone: 'ok' }
      : {
          text: `${head}: changes (${findings.length} findings, ${unmet.length} unmet)`,
          tone: 'warn',
        };
  }
  const { result: end, text } = result.value as WorkerResult;
  return {
    text: `${head}: ${end} ${stripControl(text.split('\n')[0] ?? '')}`.slice(0, 300),
    tone: end === 'pr' ? 'ok' : 'warn',
  };
}
