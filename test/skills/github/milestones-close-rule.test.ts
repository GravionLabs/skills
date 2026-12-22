import { issue, useCloseRunner } from './milestones-close-helpers';

// #1949: close -MoveTo applies the milestone rule of assign (ADR 0010).
describe('Get-Milestones.ps1 -Mode close: milestone rule of -MoveTo', () => {
  const { close, ok } = useCloseRunner();
  const labelled = (number: number, ...names: string[]) =>
    issue(number, { labels: names.map((name) => ({ name })) });
  const move = ['-Name', '1.2.0', '-MoveTo', '1.3.0'];
  // 11 is movable and listed first: it must not be moved before the later issue is refused
  const withBad = (bad: ReturnType<typeof labelled>) => ({
    FAKE_ISSUES: { 5: [issue(11), bad] },
    FAKE_PARENTS: [13],
  });

  it.each([
    { case: 'Epic', labels: ['epic'], msg: 'issue #13 is an Epic' },
    { case: 'Objective', labels: ['objective'], msg: 'issue #13 is an Objective' },
    { case: 'PBI with a parent', labels: ['pbi'], msg: '#13 is a PBI with a parent issue' },
    { case: 'Bug with a parent', labels: ['bug'], msg: '#13 is a Bug with a parent issue' },
  ])('open $case: exit 1, named, no write, also with -DryRun', async ({ labels, msg }) => {
    for (const args of [move, [...move, '-DryRun']]) {
      const { r, writes } = await close(args, withBad(labelled(13, ...labels)));
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(msg);
      expect(r.stderr).toContain('nothing was changed');
      expect(writes).toEqual([]);
    }
  });

  it('unreadable parent: exit 1, no write', async () => {
    const { r, writes } = await close(move, {
      ...withBad(labelled(13, 'pbi')),
      FAKE_FAIL: { parent: 13 },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('reading the parent of #13 failed');
    expect(writes).toEqual([]);
  });

  it('issues assign accepts are moved (PBI and Bug without parent, Feature, release-test)', async () => {
    const { out, writes } = await ok(move, {
      FAKE_ISSUES: {
        5: [
          labelled(11, 'pbi'),
          labelled(12, 'bug'),
          labelled(13, 'feature'),
          labelled(14, 'pbi', 'release-test'),
        ],
      },
      FAKE_PARENTS: [13, 14],
    });
    expect(out.closed).toBe(true);
    expect(out.moved.map((i: { number: number }) => i.number)).toEqual([11, 12, 13, 14]);
    expect(writes).toHaveLength(5);
  });

  it('-Force moves a PBI with a parent, never an Epic', async () => {
    const forced = await ok([...move, '-Force'], withBad(labelled(13, 'pbi')));
    expect(forced.out.moved.map((i: { number: number }) => i.number)).toEqual([11, 13]);
    const epic = await close([...move, '-Force'], withBad(labelled(13, 'epic')));
    expect(epic.r.status).toBe(1);
    expect(epic.writes).toEqual([]);
  });

  it('-DryRun: reports the move and the close, writes nothing', async () => {
    const { out, writes } = await ok([...move, '-DryRun'], {
      FAKE_ISSUES: { 5: [issue(11)] },
    });
    expect(out).toMatchObject({ dryRun: true, closed: true, moved: [{ number: 11 }] });
    expect(writes).toEqual([]);
  });
});
