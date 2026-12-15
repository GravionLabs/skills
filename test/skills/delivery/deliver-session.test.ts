// deliver: `runSession` of `scripts/loop/session.mts` (#1769). The contract cases take the harness as a parameter:
// each harness of `scripts/loop/harness/` runs them against a fake program of its own.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HARNESSES } from '../../../skills/delivery/deliver/scripts/harness.mts';
import { claude } from '../../../skills/delivery/deliver/scripts/loop/harness/claude.mts';
import type { Harness } from '../../../skills/delivery/deliver/scripts/loop/harness/index.mts';
import { parseWorkerResult } from '../../../skills/delivery/deliver/scripts/loop/results.mts';
import {
  alive,
  runSession,
  type SessionInput,
} from '../../../skills/delivery/deliver/scripts/loop/session.mts';
import type { WorkerResult } from '../../../skills/delivery/deliver/scripts/loop/results.mts';

const LOOP = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts/loop');
const SCHEMA = path.resolve(
  __dirname,
  '../../../skills/delivery/deliver/schema/worker-result.schema.json',
);
const RESULT = { result: 'pr', text: 'https://example.test/pull/1' };

/** A harness and the fake of its program, installed as `<bin>/<name>`. */
const FIXTURES: { harness: Harness; fake: string }[] = [
  { harness: claude, fake: path.join(__dirname, 'deliver', 'fake-claude.mjs') },
];

describe.each(FIXTURES)('runSession with the $harness.name harness', ({ harness, fake }) => {
  let root: string;
  let bin: string;
  let n = 0;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'session-'));
    bin = path.join(root, 'bin');
    mkdirSync(bin);
    copyFileSync(fake, path.join(bin, harness.name));
    chmodSync(path.join(bin, harness.name), 0o755);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const session = (
    scenario: Record<string, unknown>,
    options: Partial<SessionInput<WorkerResult>> = {},
  ) => {
    const dir = path.join(root, `case-${++n}`);
    mkdirSync(dir);
    const logFile = path.join(root, 'run', `case-${n}.jsonl`);
    const promise = runSession({
      prompt: '/deliver 1 --json',
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        FAKE_SESSION: JSON.stringify(scenario),
        FAKE_SESSION_DIR: dir,
        DELIVER_SESSION_TOKEN: 'secret',
        DELIVER_APP_KEY_FILE: '/key.pem',
      },
      parse: parseWorkerResult,
      logFile,
      harness,
      timeoutMs: 10_000,
      killGraceMs: 300,
      lingerMs: 300,
      ...options,
    });
    const record = () => JSON.parse(readFileSync(path.join(dir, 'record.json'), 'utf8'));
    const child = () => Number(readFileSync(path.join(dir, 'child.pid'), 'utf8'));
    return { promise, record, child, logFile };
  };

  it('returns the result parse accepts, with the session id, its own TMPDIR and a log', async () => {
    const ids: string[] = [];
    const { promise, record, logFile } = session(
      { id: 's-1', structured: RESULT },
      { schema: SCHEMA, onSessionId: (id) => ids.push(id) },
    );
    expect(await promise).toEqual({ ok: true, value: RESULT, sessionId: 's-1' });
    expect(ids).toEqual(['s-1']);
    const seen = record();
    expect(seen.tmpdirExists).toBe(true);
    expect(seen.hidden).toEqual([]);
    expect(existsSync(seen.tmpdir)).toBe(false);
    const log = readFileSync(logFile, 'utf8');
    expect(log).toContain('"subtype":"init"');
    expect(log).toContain('a line on stderr');
  });

  it('takes the JSON of the last message when the harness checked no schema', async () => {
    const { promise } = session({ result: `Done.\n${JSON.stringify(RESULT)}` });
    expect(await promise).toMatchObject({ ok: true, value: RESULT });
  });

  it.each([
    ['a result parse refuses', { structured: { result: 'maybe' } }, /not valid/],
    ['a message that is no JSON', { result: 'all done' }, /not valid/],
    ['no result', {}, /without a result/],
    ['an error result', { error: true }, /error/],
    ['an exit code', { result: JSON.stringify(RESULT), exit: 3 }, /exited with 3/],
  ])('maps %s to failed with a detail', async (_name, scenario, detail) => {
    const result = await session({ id: 's-2', ...scenario }).promise;
    expect(result).toMatchObject({ ok: false, cause: 'failed', sessionId: 's-2' });
    expect(result.ok === false && result.detail).toMatch(detail);
  });

  it('maps a parser that throws to failed', async () => {
    const result = await session(
      { structured: RESULT },
      {
        parse: () => {
          throw new Error('boom');
        },
      },
    ).promise;
    expect(result).toMatchObject({ ok: false, cause: 'failed' });
  });

  it('ends a session after its timeout, with the process it started', async () => {
    const { promise, child } = session({ hang: true, child: true }, { timeoutMs: 500 });
    expect(await promise).toMatchObject({ ok: false, cause: 'timeout' });
    expect(alive(child())).toBe(false);
  });

  it('ends a session on the signal, SIGKILL when it ignores SIGTERM', async () => {
    const stop = new AbortController();
    const { promise, record } = session(
      { id: 's-3', hang: true, ignoreTerm: true },
      // the stop comes once the session runs: it names its id after it took SIGTERM over
      { signal: stop.signal, onSessionId: () => stop.abort() },
    );
    expect(await promise).toMatchObject({ ok: false, cause: 'stopped', sessionId: 's-3' });
    expect(existsSync(record().tmpdir)).toBe(false);
  });

  it('ends what a session left running after a valid result', async () => {
    const { promise, child } = session({ structured: RESULT, child: true }, { schema: SCHEMA });
    expect(await promise).toMatchObject({ ok: true });
    expect(alive(child())).toBe(false);
  });

  it('ends a session that lingers after its result and keeps the result', async () => {
    const { promise } = session({ structured: RESULT, linger: true });
    expect(await promise).toMatchObject({ ok: true, value: RESULT });
  });

  it('maps a program that does not start and a missing schema to failed', async () => {
    const missing = await session({}, { env: { PATH: '/nonexistent' } }).promise;
    expect(missing).toMatchObject({ ok: false, cause: 'failed' });
    const schema = await session({}, { schema: path.join(root, 'none.json') }).promise;
    expect(schema).toMatchObject({ ok: false, cause: 'failed' });
  });
});

describe('the claude harness', () => {
  it('builds the command line of today with the schema and the denied commands', () => {
    const argv = claude.command({
      prompt: '/deliver 1; rm -rf /',
      model: 'm',
      effort: 'high',
      schema: '{"type":"object"}',
      deny: ['git push'],
    });
    expect(argv.slice(0, 3)).toEqual(['claude', '-p', '/deliver 1; rm -rf /']);
    expect(argv).toEqual(expect.arrayContaining(['--permission-mode', 'auto']));
    expect(argv.slice(argv.indexOf('--json-schema'), argv.indexOf('--json-schema') + 2)).toEqual([
      '--json-schema',
      '{"type":"object"}',
    ]);
    expect(argv.slice(argv.indexOf('--disallowedTools') + 1)).toEqual([
      'ScheduleWakeup',
      'CronCreate',
      'Bash(git push:*)',
    ]);
  });
});

describe('the harness seam', () => {
  it('no file of scripts/loop outside harness/ names a harness', () => {
    const names = [
      ...Object.keys(HARNESSES),
      ...readdirSync(path.join(LOOP, 'harness'))
        .map((file) => file.replace(/\.mts$/, ''))
        .filter((name) => name !== 'index'),
    ];
    const files = (readdirSync(LOOP, { recursive: true }) as string[]).filter(
      (file) => /\.m?[jt]s$/.test(file) && !file.startsWith(`harness${path.sep}`),
    );
    expect(files).toContain('session.mts');
    const named = files.flatMap((file) => {
      const text = readFileSync(path.join(LOOP, file), 'utf8');
      return names
        .filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(text))
        .map((name) => `${file}: ${name}`);
    });
    expect(named).toEqual([]);
  });
});
