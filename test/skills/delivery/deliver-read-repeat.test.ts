import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  create,
  isRead,
  passingFailure,
} from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { createFakeGh } from '../../helpers/fake-gh';

// #1617: a read that fails for a passing reason is repeated, a write never.
// scenario.json = { failures: n, error: stderr }: the first n calls that are not `repo view` fail with `error`.
const handler = `(call, ctx) => {
  const fs = require('fs');
  const sc = JSON.parse(fs.readFileSync(process.env.SCENARIO, 'utf8'));
  if (call.args[0] === 'repo') return { rest: 'o/r' };
  if (ctx.count('call') <= sc.failures) throw new Error(sc.error);
  if (call.args.includes('-X')) return { rest: {} };
  if (call.args[1].includes('/milestones')) return { rest: [[{ number: 1, title: 'M1', html_url: 'u' }]] };
  return { rest: [[]] };
}`;

describe('github tracker repeats a failed read', () => {
  let dir: string;
  let stopFile: string;

  const setup = (failures: number, error = 'gh: Server Error (HTTP 502)') => {
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify({ failures, error }));
    const fake = createFakeGh(dir, handler);
    const env = {
      ...fake.env({ ...process.env }),
      SCENARIO: path.join(dir, 'scenario.json'),
      DELIVER_TICK_MS: '0',
    };
    for (const [k, v] of Object.entries(env)) if (v !== undefined) vi.stubEnv(k, v);
    const logs: string[] = [];
    const stops: number[] = [];
    const tracker = create({
      cwd: dir,
      base: 'main',
      selection: { milestone: 'M1' },
      trustAuthors: false,
      stopFile,
      onStop: () => stops.push(1),
      log: (text: string) => logs.push(text),
    });
    const calls = () => fake.calls().filter((c) => c.args[0] !== 'repo');
    return { tracker, logs, stops, calls };
  };
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'read-repeat-'));
    mkdirSync(path.join(dir, 'run'));
    stopFile = path.join(dir, 'run', 'stop');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('a read that fails once with HTTP 502 succeeds on the repeat', () => {
    const { tracker, logs, calls } = setup(1);
    expect(tracker.items()).toEqual([]);
    expect(logs).toEqual([
      'gh api repos/o/r/milestones?state=all&per_page=100 failed (HTTP 502): repeats in 5 s',
    ]);
    expect(calls().length).toBeGreaterThan(1);
    expect(calls()[1]!.args).toEqual(calls()[0]!.args);
  });

  it('gives up after three repeats and names the attempts', () => {
    const { tracker, logs, calls } = setup(99);
    expect(() => tracker.items()).toThrow(/HTTP 502/);
    expect(calls()).toHaveLength(4);
    expect(logs.map((l) => l.match(/repeats in (\d+) s/)?.[1])).toEqual([
      '5',
      '15',
      '30',
      undefined,
    ]);
    expect(logs.at(-1)).toContain('after 4 attempts');
  });

  it('a write that fails with HTTP 502 is not repeated', () => {
    const { tracker, logs, calls } = setup(99);
    const pull = { id: 7, branch: 'fix/1-x' } as Parameters<typeof tracker.dropBranch>[0];
    tracker.dropBranch(pull);
    expect(calls()).toHaveLength(1);
    expect(logs).toEqual([]);
  });

  it('a stop request ends the pause', () => {
    const { tracker, stops, calls } = setup(99);
    writeFileSync(stopFile, '');
    expect(() => tracker.items()).toThrow(/stopped during the pause/);
    expect(stops).toHaveLength(1);
    expect(calls()).toHaveLength(1);
  });

  it.each([
    ['gh: Server Error (HTTP 500)', true],
    ['HTTP 503: Service Unavailable (https://api.github.com/graphql)', true],
    ['gh: Gateway Timeout (HTTP 504)', true],
    ['error connecting to api.github.com', true],
    ['Get "https://api.github.com/x": read tcp: read: connection reset by peer', true],
    ['Post "https://api.github.com/graphql": net/http: TLS handshake timeout', true],
    ['gh: Not Found (HTTP 404)', false],
    ['gh: Validation Failed: timeout (HTTP 422)', false],
    ['gh: Not Implemented (HTTP 501)', false],
    ['no checks reported on the branch', false],
  ])('judges "%s" as passing: %s', (stderr, passing) => {
    expect(passingFailure(stderr) !== undefined).toBe(passing);
  });

  it.each([
    [['api', 'repos/o/r/pulls/1'], true],
    [['api', 'repos/o/r/pulls', '--paginate', '--slurp'], true],
    [['pr', 'view', '1'], true],
    [['pr', 'checks', '1'], true],
    [['run', 'view', '--job', '1'], true],
    [['api', '-X', 'DELETE', 'repos/o/r/git/refs/heads/x'], false],
    [['api', 'graphql', '-f', 'query=mutation{x}'], false],
    [['api', 'repos/o/r/issues', '--method=POST'], false],
    [['pr', 'merge', '1'], false],
    [['issue', 'comment', '1'], false],
  ])('reads %j: %s', (args, read) => {
    expect(isRead(args)).toBe(read);
  });
});
