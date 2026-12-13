// The required checks of the base in the GitHub tracker over a fake `gh` (#1645): a failed read of the rulesets or of
// the classic branch protection throws and is read again; a 404 and a 403 that is no rate limit mean none.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { create } from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { createFakeGh } from '../../helpers/fake-gh';

const RULES = [
  { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'ci' }] } },
];
const RATE_LIMIT = 'gh: API rate limit exceeded for installation (HTTP 403)';
const BAD_GATEWAY = 'gh: Bad Gateway (HTTP 502)';
const SERVER_ERROR = 'gh: Server Error (HTTP 500)';
const PULL = { id: 7, title: 'feat: x', url: 'u', branch: 'feat/1-x' };

describe('the GitHub tracker: required checks', () => {
  const old = { PATH: process.env.PATH, tick: process.env.DELIVER_TICK_MS };
  let dir: string;
  let fake: ReturnType<typeof createFakeGh>;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'required-checks-'));
    // each answer is a list read in order, its last entry repeats; a string fails the read with it
    fake = createFakeGh(
      dir,
      `(call, ctx) => {
        const a = JSON.parse(fs.readFileSync(dir + '/answers.json', 'utf8'));
        const text = call.args.join(' ');
        const next = (key) => {
          const list = a[key];
          const value = list[Math.min(ctx.count(key), list.length) - 1];
          if (typeof value === 'string') throw new Error(value);
          return value;
        };
        if (text.includes('rules/branches')) return { rest: next('rules') };
        if (text.includes('protection/required_status_checks')) return { rest: next('classic') };
        if (text.includes('headRefOid')) return { rest: { state: 'OPEN', mergeable: 'MERGEABLE', headRefOid: 'abc' } };
        if (text.startsWith('pr checks')) return { rest: [] };
        throw new Error('gh: Not Found (HTTP 404)');
      }`,
    );
    process.env.PATH = `${fake.bin}${path.delimiter}${old.PATH}`;
    // the pauses of the tracker pass at once
    process.env.DELIVER_TICK_MS = '0';
  });
  afterEach(() => {
    process.env.PATH = old.PATH;
    if (old.tick === undefined) delete process.env.DELIVER_TICK_MS;
    else process.env.DELIVER_TICK_MS = old.tick;
    rmSync(dir, { recursive: true, force: true });
  });

  const tracker = (
    rules: unknown[],
    classic: unknown[] = ['gh: Branch not protected (HTTP 404)'],
  ) => {
    writeFileSync(path.join(dir, 'answers.json'), JSON.stringify({ rules, classic }));
    return create({ cwd: dir, repo: 'o/r', base: 'main', selection: {}, trustAuthors: false });
  };
  const reads = (route: string) =>
    fake.calls().filter((c) => c.args.join(' ').includes(route)).length;

  it.each([
    ['rules and classic protection', [RULES], [{ contexts: ['lint', 'ci'] }], ['ci', 'lint']],
    ['no rulesets on the plan', ['gh: Upgrade to GitHub Pro (HTTP 403)'], undefined, []],
    [
      'an app token without administration rights',
      [[]],
      ['gh: Resource not accessible by integration (HTTP 403)'],
      [],
    ],
  ])('reads %s', (_name, rules, classic, expected) => {
    expect(tracker(rules, classic).requiredChecks()).toEqual(expected);
  });

  it.each([
    // a 5xx is repeated three times before the read fails
    ['a 5xx of the rulesets', [...Array(4).fill(BAD_GATEWAY), RULES], undefined, 'HTTP 502'],
    // the tracker waits out a rate limit three times before the read fails
    [
      'a rate limit of the rulesets',
      [RATE_LIMIT, RATE_LIMIT, RATE_LIMIT, RATE_LIMIT, RULES],
      undefined,
      'rate limit',
    ],
    ['a 5xx of the classic protection', [RULES], [...Array(4).fill(SERVER_ERROR), {}], 'HTTP 500'],
  ])('throws on %s and reads again on the next call', (_name, rules, classic, error) => {
    const t = tracker(rules, classic);
    expect(() => t.requiredChecks()).toThrow(error);
    expect(t.requiredChecks()).toEqual(['ci']);
  });

  it('fails the gate on a rate-limited ruleset read instead of taking it as no queue', () => {
    const t = tracker([RATE_LIMIT]);
    expect(() => t.gate(PULL)).toThrow('rate limit');
    expect(reads('pr checks')).toBe(0);
    expect(reads('rules/branches')).toBeGreaterThan(1);
  });
});
