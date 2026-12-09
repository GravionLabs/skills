import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limitsReporter } from '../../../skills/delivery/deliver/scripts/limits-report.mts';

// #1550: a rate_limit_event of a Claude session is reported through `poimen-server report limits` (event JSON on stdin),
// only inside poimen, only for the loop's account, never failing or slowing the session. A fake poimen-server on PATH
// records its stdin and arguments; `exit` sets how it ends.
const event = JSON.stringify({
  type: 'rate_limit_event',
  rate_limit_info: { status: 'allowed', resetsAt: 1 },
});

describe('limits report of the deliver loop', () => {
  let dir: string;
  let bin: string;
  const KEYS = ['PATH', 'POIMEN_TERMINAL_ID', 'CLAUDE_CONFIG_DIR'] as const;
  let saved: Record<string, string | undefined>;
  let logged: string[];
  const log = (text: string) => {
    logged.push(text);
  };
  const received = () => path.join(dir, 'received.jsonl');

  function fakePoimen(exit: number) {
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      path.join(bin, 'poimen-server'),
      `#!/bin/sh\ncat >> ${JSON.stringify(received())}\necho "$@" > ${JSON.stringify(path.join(dir, 'args.txt'))}\necho failing >&2\nexit ${exit}\n`,
      { mode: 0o755 },
    );
  }

  const wait = async (ms: number) => new Promise((done) => setTimeout(done, ms));
  const sent = () =>
    existsSync(received()) ? readFileSync(received(), 'utf8').split('\n').filter(Boolean) : [];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'limits-report-'));
    bin = path.join(dir, 'bin');
    logged = [];
    saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
    process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ''}`;
    process.env.POIMEN_TERMINAL_ID = 'term-1';
    process.env.CLAUDE_CONFIG_DIR = '/accounts/loop';
    fakePoimen(0);
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('reports the event once, on stdin, with the terminal of the loop', async () => {
    limitsReporter(log)(event, '/accounts/loop');
    await wait(300);
    expect(sent()).toEqual([event]);
    expect(readFileSync(path.join(dir, 'args.txt'), 'utf8').trim()).toBe('report limits');
    expect(logged).toEqual([]);
  });

  it('starts nothing and logs nothing without POIMEN_TERMINAL_ID', async () => {
    process.env.POIMEN_TERMINAL_ID = '';
    limitsReporter(log)(event, '/accounts/loop');
    await wait(200);
    expect(sent()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('reports nothing for a session of another CLAUDE_CONFIG_DIR', async () => {
    limitsReporter(log)(event, '/accounts/other');
    await wait(200);
    expect(sent()).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('reports nothing for other lines', async () => {
    const reporter = limitsReporter(log);
    reporter('{"type":"assistant","message":{}}', '/accounts/loop');
    reporter('result: pr https://example/1', '/accounts/loop');
    await wait(200);
    expect(sent()).toEqual([]);
  });

  it('logs at most one line per run when the command fails', async () => {
    fakePoimen(1);
    const reporter = limitsReporter(log);
    reporter(event, '/accounts/loop');
    reporter(event, '/accounts/loop');
    await wait(400);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('limits report not sent');
  });

  it('logs one line and goes on when the command is missing', async () => {
    process.env.PATH = path.join(dir, 'no-such-bin');
    const reporter = limitsReporter(log);
    expect(() => reporter(event, '/accounts/loop')).not.toThrow();
    expect(() => reporter(event, '/accounts/loop')).not.toThrow();
    await wait(300);
    expect(logged).toHaveLength(1);
  });
});
