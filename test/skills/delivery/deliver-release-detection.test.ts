// A `Requires:` edge is met without a release milestone (#1754): the newest release tag holds the work; and
// `--ignore-blockers` skips the waits of leaves.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextIssue } from '../../../skills/delivery/deliver/scripts/gates/next-issue.mts';
import { requirementState } from '../../../skills/delivery/deliver/scripts/objective.mts';
import { create as createGithub } from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import type { Item, Tracker } from '../../../skills/delivery/deliver/scripts/tracker.mts';
import { createFakeGh } from '../../helpers/fake-gh';
import { create, type FakeIssue, type Scenario } from './deliver/tracker/fake.mts';
import { fixture, loop } from './deliver/run-loop';

const done = { state: 'closed', stateReason: 'completed', closedAt: '2026-01-01' } as const;
/** Feature `nr` with the closed PBI `nr + 1` as its only work. */
const feature = (nr: number, more: Partial<FakeIssue> = {}): FakeIssue[] => [
  { number: nr, title: '[Feature] f', state: 'closed', subIssues: [nr + 1] },
  { number: nr + 1, title: '[PBI] p', ...done, ...more },
];

describe('requirementState of a Feature without a tagged milestone', () => {
  let dir: string;
  let reader: Tracker;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-release-'));
    const scenario: Scenario = {
      items: [],
      repositories: {
        'o/b': {
          issues: [
            ...feature(10),
            ...feature(20),
            ...feature(30),
            ...feature(40),
            ...feature(50, { milestone: 'M007 Roadmap' }),
          ],
          merges: {
            11: ['a'.repeat(40)],
            21: ['b'.repeat(40)],
            31: ['c'.repeat(40)],
            51: ['a'.repeat(40)],
          },
          tags: ['v1.0.0', 'v1.10.0', 'v1.9.0', 'v2.0.0-rc.1', 'v2'],
          tagCommits: { 'v1.10.0': ['a'.repeat(40)], 'v2.0.0-rc.1': ['c'.repeat(40)] },
        },
      },
    };
    writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify(scenario));
    vi.stubEnv('FAKE_DIR', dir);
    reader = create({ cwd: '.', base: 'main', selection: {}, trustAuthors: false });
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const stateOf = (number: number) => requirementState({ repo: 'o/b', feature: number }, reader);
  const waiting = (number: number, cause: string) => ({
    state: 'waiting',
    reason: `upstream o/b#${number} not released (${cause})`,
  });

  it.each([
    ['no milestone', 10],
    ['a milestone without a version', 50],
  ])('is met when the newest release tag holds the merge commit: %s', (_, number) => {
    expect(stateOf(number)).toEqual({ state: 'met' });
  });

  it('waits and names the merge commit that no release tag holds', () => {
    expect(stateOf(20)).toEqual(waiting(20, 'no release tag contains bbbbbbb'));
  });

  it('does not count a pre-release tag', () => {
    expect(stateOf(30)).toEqual(waiting(30, 'no release tag contains ccccccc'));
  });

  it('waits without a merged pull request', () => {
    expect(stateOf(40)).toEqual(waiting(40, 'no merged pull request found'));
  });
});

// the fake gh is a POSIX shell wrapper
describe.skipIf(process.platform === 'win32')('the GitHub tracker (fake gh)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'deliver-release-gh-'));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  const trackerWith = (
    handler: string,
    more: { ignoreBlockers?: boolean; log?: (text: string) => void },
  ) => {
    const gh = createFakeGh(mkdtempSync(path.join(dir, 'gh-')), handler);
    vi.stubEnv('PATH', gh.env().PATH as string);
    const tracker = createGithub({
      cwd: '.',
      repo: 'o/a',
      base: 'main',
      selection: {},
      trustAuthors: true,
      ...more,
    });
    return { gh, tracker };
  };

  it('reads closing and named merged pull requests and compares each commit once', () => {
    const { gh, tracker } = trackerWith(
      `(call) => {
        const route = call.args[1];
        if (route === 'graphql') {
          const pull = (oid, more) => ({ merged: true, mergeCommit: { oid }, repository: { nameWithOwner: 'O/B' }, ...more });
          return { repository: { issue: { closedByPullRequestsReferences: { nodes: [
              pull('c1'), pull('open', { merged: false }), pull('foreign', { repository: { nameWithOwner: 'o/z' } }),
            ] } } },
            search: { nodes: [
              { title: 'feat: x (#11)', mergeCommit: { oid: 'n1' } },
              { title: 'feat: 11 others (#110)', mergeCommit: { oid: 'other' } },
              { title: 'release (#11)', mergeCommit: { oid: 'c1' } },
            ] } };
        }
        if (route.startsWith('repos/o/b/tags'))
          return { rest: [['v1', 'v1.2.0', 'v1.10.0', 'v3.0.0-rc.1'].map((name) => ({ name }))] };
        if (route.startsWith('repos/o/b/compare/v1.10.0...'))
          return { rest: { status: { c1: 'behind', n1: 'identical', d1: 'diverged' }[route.split('...')[1].split('?')[0]] } };
        throw new Error('gh: Not Found (HTTP 404)');
      }`,
      {},
    );
    const ref = { repo: 'o/b', number: 11 };
    expect(tracker.mergeCommits(ref)).toEqual(['c1', 'n1']);
    expect(tracker.mergeCommits(ref)).toEqual(['c1', 'n1']);
    expect(tracker.latestReleaseTag('o/b')).toBe('v1.10.0');
    expect(
      ['c1', 'n1', 'd1', 'gone', 'c1'].map((sha) => tracker.tagContains('o/b', 'v1.10.0', sha)),
    ).toEqual([true, true, false, false, true]);
    const routes = gh.calls().map((call) => call.args[1]);
    expect(routes.filter((route) => route === 'graphql')).toHaveLength(1);
    expect(routes.filter((route) => route?.includes('/compare/'))).toHaveLength(4);
  });

  const LEAF = `(call) => {
    const route = call.args[1].split('?')[0];
    const issue = (number, title, more = {}) => ({ number, title, state: 'open', body: '', labels: [],
      html_url: 'u', repository_url: 'https://api.github.com/repos/o/a', ...more });
    const data = {
      'repos/o/a/issues/4/dependencies/blocked_by': [issue(3, '[PBI] first')],
      'repos/o/a/issues/4': issue(4, '[PBI] leaf', { body: 'Requires: o/b@M009 released' }),
      'repos/o/b/milestones': [],
    };
    if (route in data) return { rest: call.args.includes('--slurp') ? [data[route]] : data[route] };
    throw new Error('gh: Not Found (HTTP 404)');
  }`;
  const leaf = (labels: string[] = []) => ({ id: 4, labels }) as unknown as Item;

  it('holds a leaf for its blocker without --ignore-blockers', () => {
    expect(trackerWith(LEAF, {}).tracker.waitReason(leaf())).toBe('blocked by o/a#3');
  });

  it('skips both waits with one warning each, and keeps the hold labels', () => {
    const log = vi.fn<(text: string) => void>();
    const { tracker } = trackerWith(LEAF, { ignoreBlockers: true, log });
    expect(tracker.waitReason(leaf())).toBeUndefined();
    expect(tracker.waitReason(leaf())).toBeUndefined();
    expect(log.mock.calls).toEqual([
      ['warning: o/a#4 blocked by o/a#3, run anyway'],
      ['warning: o/a#4 upstream o/b@M009 not released, run anyway'],
    ]);
    expect(tracker.waitReason(leaf(['needs-decision']))).toBe('needs-decision');
  });
});

describe('next-issue with a held leaf', () => {
  const tracker = {
    repo: 'o/a',
    leaves: () => [{ id: 4, title: 't', url: 'u', labels: [], body: '', held: 'upstream x' }],
    waitReason: () => undefined,
  };

  it('holds it without --ignore-blockers', () => {
    expect(nextIssue({ tracker, ref: '1' }).evidence.issue).toBeNull();
  });

  it('names it next with a warning with --ignore-blockers', () => {
    const log = vi.fn<(text: string) => void>();
    const result = nextIssue({ tracker, ref: '1', ignoreBlockers: true, log });
    expect(result.evidence.issue).toMatchObject({ number: 4 });
    expect(log).toHaveBeenCalledWith('warning: o/a#4 upstream x, run anyway');
  });
});

describe('deliver-loop --objective --ignore-blockers with an unmet Requires line', () => {
  fixture();

  it('starts the unit with a warning', async () => {
    const out = await loop(
      {
        items: [],
        repositories: {
          'x/app': {
            issues: [
              {
                number: 1,
                title: '[Objective] o',
                labels: ['objective'],
                body: '## Affected repos\n- x/app\nRequires: x/app@M009 released',
                subIssues: [2],
              },
              {
                number: 2,
                title: '[Feature] f',
                labels: ['feature'],
                milestone: 'M001',
                subIssues: [3],
              },
              { number: 3, title: '[PBI] p', labels: ['pbi'], milestone: 'M001' },
            ],
            milestones: [{ title: 'M001', closed: false }],
          },
        },
      },
      {
        args: ['--objective', 'x/app#1', '--ignore-blockers'],
        env: { DELIVER_APP_ID: '', DELIVER_APP_KEY_FILE: '', DELIVER_APP_KEY_COMMAND: '' },
      },
    );
    expect(out.stdout).toContain(
      'warning: x/app M001 upstream x/app@M009 not released, run anyway',
    );
    expect(out.stdout).toContain('x/app M001 starts');
  });
});
