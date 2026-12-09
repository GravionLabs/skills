import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limitsReporter } from '../../../skills/delivery/deliver/scripts/limits-report.mts';
import { fixture, loop, repo } from './deliver/run-loop';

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

// The loop itself (#1550, fake harness): the workers of the leaf flow and the retro session of a milestone report the
// rate_limit_event lines of their streams to a fake poimen-server on PATH.
describe('limits report through the deliver loop (fake harness)', () => {
  fixture();
  const one = { items: [{ id: 31, title: '[PBI] feat: last' }] };
  const milestone = { milestone: true };
  const config = () => path.join(repo, '.agents', 'config.json');
  const roots: string[] = [];
  const fresh = (prefix: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    roots.push(dir);
    return dir;
  };
  const wait = async (ms: number) => new Promise((done) => setTimeout(done, ms));
  // the reports are asynchronous: the loop may end before the fake command has read its line
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 60 && !done(); i += 1) await wait(50);
  };

  afterAll(() => {
    for (const dir of roots) rmSync(dir, { recursive: true, force: true });
  });

  // a fake poimen-server on PATH: appends its stdin (the event) to `received.jsonl`; `exit` sets how it ends
  function poimen(exit = 0) {
    const dir = fresh('limits-bin-');
    const received = path.join(dir, 'received.jsonl');
    writeFileSync(
      path.join(dir, 'poimen-server'),
      `#!/bin/sh\ncat >> ${JSON.stringify(received)}\n${exit ? 'echo failing >&2\n' : ''}exit ${exit}\n`,
      { mode: 0o755 },
    );
    return { dir, received };
  }

  // the environment of one loop run: the fake command first on PATH, the terminal, the loop's account, and a machine
  // config of its own (XDG_CONFIG_HOME), so no setting of the user reaches the run
  function loopEnv(bin: string | undefined, terminal: string): Record<string, string> {
    return {
      PATH: bin ? `${bin}${path.delimiter}${process.env.PATH ?? ''}` : (process.env.PATH ?? ''),
      POIMEN_TERMINAL_ID: terminal,
      CLAUDE_CONFIG_DIR: '/accounts/loop',
      XDG_CONFIG_HOME: fresh('limits-xdg-'),
    };
  }

  const sentLines = (file: string) =>
    existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];

  describe('with a retro after the milestone (the session the loop starts itself)', () => {
    beforeEach(() => {
      mkdirSync(path.dirname(config()), { recursive: true });
      writeFileSync(config(), JSON.stringify({ deliver: { retro: { enabled: true } } }));
    });
    afterEach(() => rmSync(config(), { force: true }));

    it('reports each rate_limit_event of a worker and of the retro once, with the terminal of the loop', async () => {
      const bin = poimen();
      const out = await loop(
        { ...one, rateLimit: true },
        { ...milestone, env: loopEnv(bin.dir, 'term-1') },
      );
      expect(out.status).toBe(0);
      expect(out.retros).toHaveLength(1);
      // every worker, review and retro session of the run prints one event
      const expected = out.sessions.length + out.reviews.length + out.retros.length;
      await until(() => sentLines(bin.received).length >= expected);
      await wait(200);
      const sent = sentLines(bin.received);
      expect(sent).toHaveLength(expected);
      for (const line of sent) expect(JSON.parse(line).type).toBe('rate_limit_event');
    });

    it('logs one line per run and goes on when the report fails', async () => {
      const bin = poimen(1);
      const out = await loop(
        { ...one, rateLimit: true },
        { ...milestone, env: loopEnv(bin.dir, 'term-1') },
      );
      expect(out.status).toBe(0);
      expect(out.final).toMatchObject({ status: 'done' });
      expect(out.merges).toHaveLength(1);
      expect(out.log.split('limits report not sent')).toHaveLength(2);
    });
  });

  it('starts nothing and logs nothing without POIMEN_TERMINAL_ID', async () => {
    const bin = poimen();
    const out = await loop({ ...one, rateLimit: true }, { env: loopEnv(bin.dir, '') });
    expect(out.status).toBe(0);
    expect(out.sessions.length).toBeGreaterThan(0);
    await wait(300);
    expect(sentLines(bin.received)).toEqual([]);
    expect(out.log).not.toContain('limits report');
  });

  it('reports nothing for a worker that runs with another CLAUDE_CONFIG_DIR (deliver.workerEnv)', async () => {
    const bin = poimen();
    const env = loopEnv(bin.dir, 'term-1');
    const machine = path.join(env.XDG_CONFIG_HOME, 'gravionlabs', 'deliver.json');
    mkdirSync(path.dirname(machine), { recursive: true });
    writeFileSync(machine, JSON.stringify({ workerEnv: { CLAUDE_CONFIG_DIR: '/accounts/other' } }));
    const out = await loop({ ...one, rateLimit: true }, { env });
    expect(out.status).toBe(0);
    expect(out.sessions.length).toBeGreaterThan(0);
    await wait(300);
    expect(sentLines(bin.received)).toEqual([]);
  });
});
