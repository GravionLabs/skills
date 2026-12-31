// #1443: the script that opens or updates the pull request of a delivered issue.
import { describe, expect, it } from 'vitest';
import {
  type Gh,
  openPullRequest,
  pullRequestTitle,
  refusal,
} from '../../../skills/delivery/deliver/scripts/open-pull-request.mts';

const issueText = '# [PBI] feat(deliver): a script opens it\n\n## Risk\n\nLevel: medium. Why.\n';
const body = (risk: string) =>
  `## Summary\n\nx\n\n## Changes\n\n- y\n\n## Verification\n\nok\n\n## Risk\n\n${risk}\n`;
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

  it('drops the issue number of the issue file and the level prefix (#1819)', () => {
    expect(pullRequestTitle('# #7 [PBI] feat(deliver): a script opens it\n\nbody', 7)).toBe(
      'feat(deliver): a script opens it (#7)',
    );
    expect(pullRequestTitle('# #7 [Bug] fix: a title\n\nbody', 7)).toBe('fix: a title (#7)');
  });

  it('creates a pull request with the title, Closes and the run', () => {
    const f = fake([]);
    const out = openPullRequest(f.gh, input('Level: medium. Touches the loop.', 'run-1'), f.write);
    expect(out).toEqual({ url: 'https://github.com/o/r/pull/9', created: true });
    const create = f.calls.find((c) => c[1] === 'create');
    expect(create).toContain('feat(deliver): a script opens it (#7)');
    expect(f.bodies[0]).toMatch(/\nCloses #7\nRun: run-1\n$/);
  });

  it('takes a body without a risk level, or below the level of the issue', () => {
    expect(refusal(body('Fine.'))).toBeUndefined();
    expect(refusal(body('Level: low.'))).toBeUndefined();
  });

  it('takes a body of an older session with a section it no longer asks for', () => {
    expect(refusal(`${body('Level: low.')}\n## Visual proof\n\nN/A: no UI\n`)).toBeUndefined();
  });

  it('refuses a body without a required section, before any call', () => {
    expect(refusal('## Risk\n\nLevel: medium.\n')).toMatch(/## Summary/);
    const f = fake([]);
    expect(() => openPullRequest(f.gh, { ...input('x'), body: 'x' }, f.write)).toThrow(/refused/);
    expect(f.calls).toEqual([]);
  });

  it('updates the existing pull request of the branch and keeps one Closes line', () => {
    const f = fake([
      { number: 3, url: 'https://github.com/o/r/pull/3', baseRefName: 'release/next' },
    ]);
    const text = `${body('Level: medium.')}\nCloses #7\n`;
    const out = openPullRequest(f.gh, { ...input('x'), body: text }, f.write);
    expect(out).toEqual({ url: 'https://github.com/o/r/pull/3', created: false });
    expect(f.calls.some((c) => c[1] === 'create')).toBe(false);
    expect(f.calls.find((c) => c[1] === 'edit')?.[2]).toBe('3');
    expect(f.bodies[0]?.match(/Closes #7/g)).toHaveLength(1);
  });

  it('refuses when the open pull request of the branch targets another base, and creates none (#1882)', () => {
    const f = fake([{ number: 3, url: 'https://github.com/o/r/pull/3', baseRefName: 'feat/5-y' }]);
    expect(() => openPullRequest(f.gh, input('Level: medium.'), f.write)).toThrow(
      'the open pull request #3 of feat/7-x targets feat/5-y, not release/next',
    );
    const list = f.calls.find((c) => c[1] === 'list');
    expect(list).toEqual(expect.arrayContaining(['--head', 'feat/7-x']));
    expect(list).not.toContain('--base');
    expect(f.calls.filter((c) => c[1] === 'create' || c[1] === 'edit')).toEqual([]);
  });
});
