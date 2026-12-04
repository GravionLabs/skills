// #1443: the script that opens or updates the pull request of a delivered issue.
import { describe, expect, it } from 'vitest';
import {
  type Gh,
  openPullRequest,
  pullRequestTitle,
  refusal,
} from '../../../skills/delivery/deliver/scripts/open-pull-request.mts';
import { judgeRisk } from '../../../skills/delivery/deliver/scripts/review.mts';

const issueText = '# [PBI] feat(deliver): a script opens it\n\n## Risk\n\nLevel: medium. Why.\n';
const body = (risk: string) =>
  `## Summary\n\nx\n\n## Changes\n\n- y\n\n## Verification\n\nok\n\n## Risk\n\n${risk}\n\n## Visual proof\n\nNone: no UI.\n`;
const input = (risk: string, run?: string) => ({
  issue: 7,
  base: 'release/next',
  branch: 'feat/7-x',
  body: body(risk),
  issueText,
  run,
});

function fake(open: unknown[]) {
  const calls: string[][] = [];
  const bodies: string[] = [];
  const gh: Gh = (...args) => {
    calls.push(args);
    if (args[1] === 'list') return JSON.stringify(open);
    return 'https://github.com/o/r/pull/9';
  };
  return { calls, bodies, gh, write: (t: string) => (bodies.push(t), '/tmp/body.md') };
}

describe('open-pull-request', () => {
  it('computes the title from the issue', () => {
    expect(pullRequestTitle(issueText, 7)).toBe('feat(deliver): a script opens it (#7)');
  });

  it('creates a pull request whose body judgeRisk reads', () => {
    const f = fake([]);
    const out = openPullRequest(f.gh, input('Level: medium. Touches the loop.', 'run-1'), f.write);
    expect(out).toEqual({ url: 'https://github.com/o/r/pull/9', created: true });
    const create = f.calls.find((c) => c[1] === 'create');
    expect(create).toContain('feat(deliver): a script opens it (#7)');
    expect(f.bodies[0]).toMatch(/\nCloses #7\nRun: run-1\n$/);
    expect(judgeRisk(f.bodies[0] as string, issueText).level).toBe('medium');
  });

  it('refuses a body without a level, with the reason', () => {
    const f = fake([]);
    expect(() => openPullRequest(f.gh, input('Fine.'), f.write)).toThrow(/no "Level:/);
    expect(f.calls).toEqual([]);
  });

  it('refuses a level below the issue, with or without a Lowered line (#1459)', () => {
    expect(refusal(body('Level: low.'), issueText)).toBe(
      '## Risk states low, below the medium of the issue: state at least medium',
    );
    expect(refusal(body('Level: low.\nLowered: only docs changed here'), issueText)).toMatch(
      /below the medium/,
    );
    expect(refusal(body('Level: high.'), issueText)).toBeUndefined();
  });

  it('refuses a body without a required section', () => {
    expect(refusal('## Risk\n\nLevel: medium.\n', issueText)).toMatch(/## Summary/);
  });

  it('updates the existing pull request of the branch and keeps one Closes line', () => {
    const f = fake([{ number: 3, url: 'https://github.com/o/r/pull/3' }]);
    const text = `${body('Level: medium.')}\nCloses #7\n`;
    const out = openPullRequest(f.gh, { ...input('x'), body: text }, f.write);
    expect(out).toEqual({ url: 'https://github.com/o/r/pull/3', created: false });
    expect(f.calls.some((c) => c[1] === 'create')).toBe(false);
    expect(f.calls.find((c) => c[1] === 'edit')?.[2]).toBe('3');
    expect(f.bodies[0]?.match(/Closes #7/g)).toHaveLength(1);
  });
});
