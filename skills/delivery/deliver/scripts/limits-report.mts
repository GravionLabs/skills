// The `rate_limit_event` lines of the Claude sessions of the loop, reported to poimen-server (`report limits`, the event
// JSON on stdin) so the start gate and the pause of poimen see the newest reading (#1550). Only inside poimen
// (`POIMEN_TERMINAL_ID`), only for the account of the loop (the same `CLAUDE_CONFIG_DIR`), never for Copilot. The
// report runs asynchronously and is ended after 5 seconds: a failing or hanging report never fails or slows a session.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = 5000;

export type LimitsReporter = (line: string, configDir: string | undefined) => void;

/** True for a `rate_limit_event` line of the stream-json of Claude Code. */
export function isRateLimitEvent(line: string): boolean {
  if (!line.startsWith('{') || !line.includes('"rate_limit_event"')) return false;
  try {
    return JSON.parse(line)?.type === 'rate_limit_event';
  } catch {
    return false;
  }
}

/**
 * A reporter for one run: at most one warning line per run when the command is missing or fails. `configDir` is the
 * `CLAUDE_CONFIG_DIR` the session runs with; another one than the loop's belongs to another account, nothing is sent.
 */
export function limitsReporter(log: (text: string, tone?: 'warn') => void): LimitsReporter {
  let warned = false;
  const warn = (text: string) => {
    if (warned) return;
    warned = true;
    log(`limits report not sent: ${text}`, 'warn');
  };
  return (line, configDir) => {
    if (!process.env.POIMEN_TERMINAL_ID) return;
    if (configDir !== process.env.CLAUDE_CONFIG_DIR) return;
    if (!isRateLimitEvent(line)) return;
    let child: ReturnType<typeof spawn>;
    try {
      // the terminal defaults to POIMEN_TERMINAL_ID, the account is the one poimen knows for the terminal
      child = spawn('poimen-server', ['report', 'limits'], { stdio: ['pipe', 'ignore', 'pipe'] });
    } catch (error) {
      warn((error as Error).message);
      return;
    }
    const timer = setTimeout(() => {
      warn('timed out');
      child.kill();
    }, TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      warn(error.message);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && code !== null) warn(`exit ${code}`);
    });
    child.stdin?.on('error', () => {}); // the command may exit before it reads the line
    child.stdin?.end(`${line}\n`);
  };
}

const reporters = new WeakMap<object, LimitsReporter>();

/** The reporter of one run (`run` is the object whose `log` writes the warning). */
export function limitsReporterOf(run: {
  log: (text: string, tone?: 'warn') => void;
}): LimitsReporter {
  let reporter = reporters.get(run);
  if (!reporter) {
    reporter = limitsReporter((text, tone) => run.log(text, tone));
    reporters.set(run, reporter);
  }
  return reporter;
}
