import { issue, ms, useCloseRunner } from './milestones-close-helpers';

// #206: Get-Milestones.ps1 -Mode close. The milestone rule of -MoveTo is in milestones-close-rule.test.ts.
describe('Get-Milestones.ps1 -Mode close', () => {
  const { close, ok } = useCloseRunner();
  const patch = ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/milestones/5', '-f', 'state=closed'];

  it('tagged milestone without open issues is closed (leading v dropped)', async () => {
    const { out, writes } = await ok(['-Name', 'v1.2.0']);
    expect(out).toMatchObject({
      closed: true,
      milestone: { number: 5, title: '1.2.0', state: 'closed' },
      moved: [],
      openIssues: [],
    });
    expect(writes).toEqual([patch]);
  });

  it('already closed: nothing changes', async () => {
    const { out, writes } = await ok(['-Name', '1.1.0'], { FAKE_TAGS: [] });
    expect(out).toMatchObject({ closed: false, milestone: { number: 4, state: 'closed' } });
    expect(writes).toEqual([]);
  });

  it('open issues without -MoveTo: listed, nothing closed or moved, pull requests ignored', async () => {
    const { out, writes } = await ok(['-Name', '1.2.0'], {
      FAKE_ISSUES: { 5: [issue(11), issue(12, { pull_request: {} })] },
    });
    expect(out).toMatchObject({
      closed: false,
      milestone: { state: 'open' },
      moved: [],
      openIssues: [{ number: 11, title: 'issue 11' }],
    });
    expect(out.openIssues).toHaveLength(1);
    expect(writes).toEqual([]);
  });

  it('open issues with -MoveTo, over several pages: moved to the existing milestone, then closed', async () => {
    const { out, writes } = await ok(['-Name', '1.2.0', '-MoveTo', 'v1.3.0'], {
      FAKE_ISSUE_PAGES: { 5: [[issue(11), issue(12, { pull_request: {} })], [issue(13)]] },
    });
    expect(out).toMatchObject({
      closed: true,
      moved: [{ number: 11 }, { number: 13 }],
      openIssues: [],
    });
    expect(writes).toEqual([
      ['issue', 'edit', '11', '--milestone', '1.3.0'],
      ['issue', 'edit', '13', '--milestone', '1.3.0'],
      patch,
    ]);
  });

  it.each([
    {
      case: 'title is not x.y.z',
      args: ['-Name', 'next'],
      env: {},
      msg: "invalid milestone name 'next'",
    },
    {
      case: 'milestone missing',
      args: ['-Name', '9.9.9'],
      env: {},
      msg: "milestone '9.9.9' not found",
    },
    { case: 'tag missing', args: ['-Name', '1.3.0'], env: {}, msg: 'tag v1.3.0 does not exist' },
    {
      case: '-MoveTo is the milestone being closed',
      args: ['-Name', '1.2.0', '-MoveTo', '1.2.0'],
      env: { FAKE_ISSUES: { 5: [issue(11)] } },
      msg: 'target milestone is the milestone to close',
    },
    {
      case: '-MoveTo does not exist, no open issues',
      args: ['-Name', '1.2.0', '-MoveTo', '2.0.0'],
      env: {},
      msg: "target milestone '2.0.0' not found",
    },
    {
      case: '-MoveTo is closed, no open issues',
      args: ['-Name', '1.2.0', '-MoveTo', '1.1.0'],
      env: {},
      msg: "target milestone '1.1.0' is closed",
    },
    {
      case: '-MoveTo is invalid, no open issues',
      args: ['-Name', '1.2.0', '-MoveTo', 'later'],
      env: {},
      msg: "invalid -MoveTo 'later'",
    },
  ])('$case: exit 1, no write', async ({ args, env, msg }) => {
    const { r, writes } = await close(args, env);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(msg);
    expect(writes).toEqual([]);
  });

  it('failing issue edit: exit 1 with the moved-so-far list, milestone not closed', async () => {
    const { r, writes } = await close(['-Name', '1.2.0', '-MoveTo', '1.3.0'], {
      FAKE_ISSUES: { 5: [issue(11), issue(13)] },
      FAKE_FAIL: { edit: '13' },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('moving #13 to milestone 1.3.0 failed (moved so far: #11)');
    expect(writes.some((w) => w.includes('PATCH'))).toBe(false);
  });

  it('failing PATCH: exit 1 after the issues were moved', async () => {
    const { r, writes } = await close(['-Name', '1.2.0', '-MoveTo', '1.3.0'], {
      FAKE_ISSUES: { 5: [issue(11)] },
      FAKE_FAIL: { patch: true },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('closing milestone 1.2.0 failed');
    expect(writes).toEqual([['issue', 'edit', '11', '--milestone', '1.3.0'], patch]);
  });

  describe('numbered milestones (#234)', () => {
    const numbered = {
      FAKE_TAGS: ['v1.0.0', 'v1.1.0', 'v1.2.0'],
      FAKE_MILESTONES: [
        ms(7, 'M1 (1.0.0)', 'closed'),
        ms(8, 'M2'),
        ms(9, 'M3'),
        ms(10, '1.1.0', 'closed'),
      ],
    };
    const patchM = (n: number, title: string) => [
      'api',
      '-X',
      'PATCH',
      `repos/{owner}/{repo}/milestones/${n}`,
      '-f',
      'state=closed',
      '-f',
      `title=${title}`,
    ];

    it('without -Version: the newest release tag without a milestone, renamed and closed in one PATCH', async () => {
      const { out, writes } = await ok(['-Name', 'M2'], numbered);
      expect(out).toMatchObject({
        closed: true,
        version: '1.2.0',
        milestone: { number: 8, title: 'M002 (1.2.0)', state: 'closed' },
      });
      expect(writes).toEqual([patchM(8, 'M002 (1.2.0)')]);
    });

    it('with -Version: that tag is used even when a newer one exists', async () => {
      const { out, writes } = await ok(['-Name', 'M2', '-Version', 'v1.2.0'], {
        ...numbered,
        FAKE_TAGS: ['v1.2.0', 'v1.3.0'],
      });
      expect(out).toMatchObject({ closed: true, version: '1.2.0' });
      expect(writes).toEqual([patchM(8, 'M002 (1.2.0)')]);
    });

    it('with -Version carried by another milestone: accepted, both milestones share the version (#716)', async () => {
      const { out, writes } = await ok(['-Name', 'M2', '-Version', '1.0.0'], numbered);
      expect(out).toMatchObject({
        closed: true,
        version: '1.0.0',
        milestone: { number: 8, title: 'M002 (1.0.0)', state: 'closed' },
      });
      expect(writes).toEqual([patchM(8, 'M002 (1.0.0)')]);
    });

    it('open issues moved to M<m>, then renamed and closed', async () => {
      const { out, writes } = await ok(['-Name', 'M2', '-MoveTo', 'M3'], {
        ...numbered,
        FAKE_ISSUES: { 8: [issue(21)] },
      });
      expect(out).toMatchObject({ closed: true, moved: [{ number: 21 }] });
      expect(writes).toEqual([
        ['issue', 'edit', '21', '--milestone', 'M3'],
        patchM(8, 'M002 (1.2.0)'),
      ]);
    });

    it('already closed (found by M<n> although the title has the version): unchanged', async () => {
      const { out, writes } = await ok(['-Name', 'M1'], numbered);
      expect(out).toMatchObject({ closed: false, milestone: { number: 7, state: 'closed' } });
      expect(writes).toEqual([]);
    });

    it.each([
      {
        case: 'no unassigned release tag',
        args: ['-Name', 'M2'],
        env: { FAKE_TAGS: ['v1.0.0', 'v1.1.0'] },
        msg: 'pass -Version x.y.z to give this milestone the version of another one',
      },
      {
        case: '-Version tag missing',
        args: ['-Name', 'M2', '-Version', '9.0.0'],
        env: {},
        msg: 'tag v9.0.0 does not exist',
      },
      {
        case: '-Version not x.y.z',
        args: ['-Name', 'M2', '-Version', 'soon'],
        env: {},
        msg: "invalid -Version 'soon'",
      },
    ])('$case: exit 1, no write', async ({ args, env, msg }) => {
      const { r, writes } = await close(args, { ...numbered, ...env });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(msg);
      expect(writes).toEqual([]);
    });
  });
});
