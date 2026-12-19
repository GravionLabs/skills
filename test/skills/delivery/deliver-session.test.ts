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
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/** A harness, its module and the fake of its program, installed as `<bin>/<name>`. */
const FIXTURES: { harness: Harness; module: string; fake: string }[] = [
  {
    harness: claude,
    module: path.join(LOOP, 'harness', 'claude.mts'),
    fake: path.join(__dirname, 'deliver', 'fake-claude.mjs'),
  },
];

const isHarness = (value: unknown): value is Harness =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as Harness).name === 'string' &&
  typeof (value as Harness).command === 'function' &&
  typeof (value as Harness).read === 'function';

describe.each(FIXTURES)(
  'runSession with the $harness.name harness',
  ({ harness, module, fake }) => {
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
        prompt: '/deliver 1',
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
      expect(seen.ghWrapper).toBe('off');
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

    it('leaves no timer behind: the caller exits as soon as runSession returned', () => {
      const dir = path.join(root, `case-${++n}`);
      mkdirSync(dir);
      // its own process: only there an open timer shows, as the time from the return to the exit
      const script = `
      import { runSession } from ${JSON.stringify(pathToFileURL(path.join(LOOP, 'session.mts')).href)};
      import * as module from ${JSON.stringify(pathToFileURL(module).href)};
      import { parseWorkerResult } from ${JSON.stringify(pathToFileURL(path.join(LOOP, 'results.mts')).href)};
      const harness = Object.values(module).find((value) => value?.name === ${JSON.stringify(harness.name)});
      const result = await runSession({
        prompt: '/deliver 1', cwd: ${JSON.stringify(dir)}, parse: parseWorkerResult, harness,
        logFile: ${JSON.stringify(path.join(dir, 'session.log'))}, lingerMs: 20000, timeoutMs: 60000,
      });
      const returned = Date.now();
      process.on('exit', () => console.log(JSON.stringify({ ok: result.ok, after: Date.now() - returned })));
    `;
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          FAKE_SESSION: JSON.stringify({ structured: RESULT }),
          FAKE_SESSION_DIR: dir,
        },
        encoding: 'utf8',
      });
      const { ok, after } = JSON.parse(out.trim().split('\n').pop() ?? '{}');
      expect(ok).toBe(true);
      expect(after).toBeLessThan(1000);
    });

    it('maps a program that does not start and a missing schema to failed', async () => {
      const missing = await session({}, { env: { PATH: '/nonexistent' } }).promise;
      expect(missing).toMatchObject({ ok: false, cause: 'failed' });
      const schema = await session({}, { schema: path.join(root, 'none.json') }).promise;
      expect(schema).toMatchObject({ ok: false, cause: 'failed' });
    });
  },
);

describe('the claude harness', () => {
  it('passes the schemas without $schema and top-level oneOf, anyOf, allOf, which claude refuses (#1772)', () => {
    for (const file of ['worker-result.schema.json', 'review-verdict.schema.json']) {
      const text = readFileSync(path.join(LOOP, '..', '..', 'schema', file), 'utf8');
      const argv = claude.command({ prompt: 'p', schema: text });
      const passed: unknown = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '');
      const schema = JSON.parse(text) as Record<string, unknown>;
      expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      const kept = Object.fromEntries(
        Object.entries(schema).filter(
          ([key]) => !['$schema', 'oneOf', 'anyOf', 'allOf'].includes(key),
        ),
      );
      expect(kept.properties).toBeDefined();
      expect(passed).toEqual(kept);
    }
  });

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
  it('no file of scripts/loop outside harness/ names a harness', async () => {
    // the names of the seam: every harness object its folder exports, and the files that hold one
    const modules = readdirSync(path.join(LOOP, 'harness')).filter((file) => file.endsWith('.mts'));
    const exported = await Promise.all(
      modules.map((file) => import(pathToFileURL(path.join(LOOP, 'harness', file)).href)),
    );
    const names = [
      ...new Set([
        ...exported.flatMap((m) => Object.values(m as object).filter(isHarness)).map((h) => h.name),
        ...modules.map((file) => file.replace(/\.mts$/, '')).filter((name) => name !== 'index'),
      ]),
    ];
    expect(names).toContain(claude.name);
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
