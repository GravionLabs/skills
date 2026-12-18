// The selection of the new loop (#1771): `loop/select.mts`, `loop/requires.mts` and the pure parts of `loop/main.mts`.
import { describe, expect, it } from 'vitest';
import { bodyHash, markComment } from '../../../skills/delivery/planner/scripts/ready-mark.mts';
import {
  exitOf,
  machineSessions,
  parseCommandLine,
  routeSummary,
  summary,
} from '../../../skills/delivery/deliver/scripts/loop/main.mts';
import {
  type RequiresReader,
  waitReason,
} from '../../../skills/delivery/deliver/scripts/loop/requires.mts';
import {
  createSelectGitHub,
  holdReason,
  resolveBase,
  type SelectGitHub,
  selection,
} from '../../../skills/delivery/deliver/scripts/loop/select.mts';
import type { TrackedIssue } from '../../../skills/delivery/deliver/scripts/loop/requires.mts';

const tracked = (number: number, extra: Partial<TrackedIssue> = {}): TrackedIssue => ({
  repo: 'o/r',
  number,
  title: `[PBI] feat: ${number}`,
  url: `https://github.test/o/r/issues/${number}`,
  body: '',
  labels: ['pbi'],
  state: 'open',
  ...extra,
});

/** A reader over a list of issues; `parents` maps an issue to its parent. */
function reader(
  issues: TrackedIssue[],
  more: Partial<RequiresReader> & { parents?: Record<number, number> } = {},
): RequiresReader {
  const find = (ref: { repo: string; number: number }) =>
    issues.find((i) => i.repo === ref.repo && i.number === ref.number);
  return {
    issue: async (ref) => find(ref),
    parent: async (ref) => {
      const parent = more.parents?.[ref.number];
      return parent ? find({ repo: ref.repo, number: parent }) : undefined;
    },
    subIssues: async (ref) =>
      issues.filter((i) => more.parents?.[i.number] === ref.number && i.repo === ref.repo),
    milestones: async () => [],
    hasTag: async () => false,
    mergeCommits: async () => [],
    latestReleaseTag: async () => undefined,
    tagContains: async () => false,
    blockers: async () => [],
    ...more,
  };
}

describe('waitReason', () => {
  it('names the first blocked-by link that holds, in any repository', async () => {
    const r = reader([], {
      blockers: async () => [
        { repo: 'o/r', number: 4, state: 'closed', stateReason: 'completed' },
        { repo: 'x/y', number: 5, state: 'closed', stateReason: 'not_planned' },
      ],
    });
    expect(await waitReason(tracked(12), r)).toBe('blocked by x/y#5 (closed as not planned)');
  });

  it('reads the Requires: lines of the issue and of its Feature', async () => {
    const feature = tracked(3, {
      title: '[Feature] f',
      labels: ['feature'],
      body: 'Requires: x/y@M002 released',
    });
    const r = reader([feature], {
      parents: { 12: 3 },
      milestones: async () => [{ title: 'M002 (1.0.0)', closed: false }],
    });
    expect(await waitReason(tracked(12), r)).toBe('upstream x/y@M002 not released');
    const released = reader([feature], {
      parents: { 12: 3 },
      milestones: async () => [{ title: 'M002 (1.0.0)', closed: true }],
    });
    expect(await waitReason(tracked(12), released)).toBeUndefined();
  });

  it('meets a Requires: of a Feature when a release tag holds the merge of its last PBI', async () => {
    const upstream = tracked(7, {
      repo: 'x/y',
      title: '[Feature] up',
      labels: ['feature'],
      state: 'closed',
      stateReason: 'completed',
    });
    const pbi = tracked(8, {
      repo: 'x/y',
      state: 'closed',
      stateReason: 'completed',
      closedAt: '2026-12-01T00:00:00Z',
    });
    const issue = tracked(12, { body: 'Requires: x/y#7' });
    const base = { parents: { 8: 7 }, mergeCommits: async () => ['a'.repeat(40)] };
    const unreleased = reader([upstream, pbi], { ...base, latestReleaseTag: async () => 'v1.0.0' });
    expect(await waitReason(issue, unreleased)).toBe(
      'upstream x/y#7 not released (no release tag contains aaaaaaa)',
    );
    const released = reader([upstream, pbi], {
      ...base,
      latestReleaseTag: async () => 'v1.0.0',
      tagContains: async () => true,
    });
    expect(await waitReason(issue, released)).toBeUndefined();
  });
});

describe('selection', () => {
  const github = (issues: TrackedIssue[], parents: Record<number, number> = {}): SelectGitHub => ({
    ...reader(issues, { parents }),
    repo: 'o/r',
    milestoneIssues: async (key) =>
      key === 'M001'
        ? issues.filter((i) => i.milestone === 'M001' && i.state === 'open')
        : undefined,
    readyReason: async () => undefined,
    branchExists: async () => false,
    defaultBranch: async () => 'main',
  });

  it('takes the PBIs and Bugs of a milestone and below its Features, of this repository, each once', async () => {
    const issues = [
      tracked(12, { milestone: 'M001' }),
      tracked(3, { title: '[Feature] f', labels: ['feature'], milestone: 'M001' }),
      tracked(13, { labels: ['bug'] }),
      tracked(14, { repo: 'x/y' }),
      tracked(15, { state: 'closed' }),
      tracked(16, { title: '[Epic] e', labels: ['epic'] }),
    ];
    const picked = await selection(
      [
        { kind: 'milestone', key: 'M001' },
        { kind: 'issue', number: 12 },
      ],
      github(issues, { 13: 3, 14: 3, 15: 3 }),
    );
    expect(picked.map((i) => i.number)).toEqual([12, 13]);
    await expect(selection([{ kind: 'issue', number: 16 }], github(issues))).rejects.toThrow(
      '#16 is no PBI, Bug or Feature',
    );
    await expect(selection([{ kind: 'milestone', key: 'M009' }], github(issues))).rejects.toThrow(
      'no milestone M009',
    );
  });
});

describe('resolveBase', () => {
  const github = (exists: boolean) => ({
    branchExists: async (name: string) => exists && name === 'release/next',
    defaultBranch: async () => 'main',
  });
  it.each([
    ['flag', 'cfg', true, 'flag'],
    [undefined, 'cfg', true, 'cfg'],
    [undefined, undefined, true, 'release/next'],
    [undefined, undefined, false, 'main'],
  ])('--base %s, deliver.base %s, release/next %s: %s', async (flag, configured, exists, base) => {
    expect(await resolveBase(flag, configured, github(exists))).toBe(base);
  });
});

describe('the command line', () => {
  it('reads targets and flags; refuses anything else', () => {
    expect(parseCommandLine(['12', 'M003', '--base', 'release/next', '--watch'])).toEqual({
      targets: [
        { kind: 'issue', number: 12 },
        { kind: 'milestone', key: 'M003' },
      ],
      base: 'release/next',
      watch: true,
      dryRun: false,
    });
    expect(() => parseCommandLine(['12', '--parallel', '3'])).toThrow();
    expect(() => parseCommandLine(['foo'])).toThrow('foo is no issue number');
  });

  it('reads sessions, else its old name machineSessions, else 4', () => {
    expect(machineSessions({ sessions: 2, machineSessions: 6 })).toBe(2);
    expect(machineSessions({ machineSessions: 6 })).toBe(6);
    expect(machineSessions({})).toBe(4);
    expect(() => machineSessions({ sessions: 0 })).toThrow('whole number from 1');
  });

  it('ends with the lists and the exit code of the run', () => {
    const ledger = {
      merged: new Map([[12, 'pull request #100']]),
      needsYou: new Map<number, string>(),
      waiting: new Map([[13, 'blocked by o/r#12']]),
    };
    expect(summary(ledger)).toEqual([
      'merged: 1',
      '  #12 pull request #100',
      'needs you: none',
      'waiting: 1',
      '  #13 blocked by o/r#12',
    ]);
    expect(exitOf(ledger)).toBe(2);
    expect(exitOf({ ...ledger, waiting: new Map() })).toBe(0);
    expect(exitOf({ ...ledger, failed: 'x' })).toBe(1);
  });

  it('names the five routes with the most calls that were not answered 304, and the GraphQL calls with their points (#1835)', () => {
    const route = (calls: number, notModified = 0) => ({ calls, notModified, limitWaits: 0 });
    const byRoute = {
      cached: route(50, 49),
      a: route(9),
      b: route(8),
      c: route(7),
      'graphql:pulls': { ...route(6), points: 12 },
      e: route(5),
      'graphql:checkState': route(1),
    };
    const byToken = { app: route(80, 49), login: route(5) };
    expect(routeSummary({ ...route(85, 49), byRoute, byToken })).toEqual([
      'gh calls per token: app 80, login 5',
      'graphql: 7 calls, 12 points',
      'top gh routes:',
      '  a: 9 calls, 0 not modified, 0 waits',
      '  b: 8 calls, 0 not modified, 0 waits',
      '  c: 7 calls, 0 not modified, 0 waits',
      '  graphql:pulls: 6 calls, 0 not modified, 0 waits, 12 points',
      '  e: 5 calls, 0 not modified, 0 waits',
    ]);
  });
});

describe('createSelectGitHub: the ready mark', () => {
  const body = 'the text';
  const mark = markComment(bodyHash(body), '2026-12-15');
  const ghOf =
    (comments: { login: string; association: string; body: string }[], routes: string[] = []) =>
    async (args: string[]) => {
      const route = args[1] ?? '';
      routes.push(route);
      if (route.startsWith('repos/o/r/issues/12/comments')) {
        const page = comments.map((c, id) => ({
          id,
          body: c.body,
          author_association: c.association,
          user: { login: c.login },
        }));
        // a list is read one page at a time (`api <route> -i`), unless it has more than one
        return JSON.stringify(args.includes('--slurp') ? [page] : page);
      }
      const permission = /collaborators\/(\w+)\/permission/.exec(route)?.[1];
      if (permission)
        return JSON.stringify({ permission: permission === 'owner' ? 'admin' : 'read' });
      throw new Error(`unexpected ${route}`);
    };

  it.each([
    [
      'a mark of a person with write access',
      [{ login: 'owner', association: 'OWNER', body: mark }],
      body,
      undefined,
    ],
    [
      'a mark of a person who may only read',
      [{ login: 'reader', association: 'COLLABORATOR', body: mark }],
      body,
      'not ready',
    ],
    [
      'a body changed after the mark',
      [{ login: 'owner', association: 'OWNER', body: mark }],
      'new text',
      'not ready: changed since its acceptance',
    ],
    ['no mark', [], body, 'not ready'],
  ])('%s', async (_case, comments, issueBody, reason) => {
    const github = createSelectGitHub({ repo: 'o/r', gh: ghOf(comments) });
    const issue = tracked(12, { body: issueBody, labels: ['pbi', 'ready'] });
    expect(await github.readyReason(issue)).toBe(reason);
  });

  it('reads the comments, not the issue, and the permission of marker authors only', async () => {
    const chatter = Array.from({ length: 10 }, (_, i) => ({
      login: `member${i}`,
      association: 'MEMBER',
      body: 'a remark',
    }));
    const routes: string[] = [];
    const comments = [...chatter, { login: 'owner', association: 'OWNER', body: mark }];
    const github = createSelectGitHub({ repo: 'o/r', gh: ghOf(comments, routes) });
    const issue = tracked(12, { body, labels: ['pbi', 'Ready'] });

    expect(await github.readyReason(issue)).toBeUndefined();

    expect(routes.filter((r) => r === 'repos/o/r/issues/12')).toEqual([]);
    expect(routes.filter((r) => r.includes('/collaborators/'))).toEqual([
      'repos/o/r/collaborators/owner/permission',
    ]);
  });

  it('holds an issue without the label ready as not ready, without any read', async () => {
    const github = createSelectGitHub({
      repo: 'o/r',
      gh: async (args) => {
        throw new Error(`unexpected read ${args.join(' ')}`);
      },
    });
    expect(await holdReason(tracked(12), github)).toBe('not ready');
  });
});
