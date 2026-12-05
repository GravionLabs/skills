import { describe, expect, it } from 'vitest';
import {
  baseVerdict,
  sharedRedOf,
} from '../../../skills/delivery/deliver/scripts/tracker/github.mts';

const run = (name: string, conclusion: string | null, status = 'completed') => ({
  name,
  status,
  conclusion,
  html_url: null,
  details_url: `https://example.test/${name}`,
});
const red = (name: string) => ({ name, url: `https://example.test/pr/${name}` });

describe('sharedRedOf (#1500)', () => {
  it('two pull requests red in the same job with unrelated diffs: one base failure naming both', () => {
    expect(
      sharedRedOf([
        { id: 1, red: [red('e2e')], files: ['a.ts'] },
        { id: 2, red: [red('e2e')], files: ['b.ts'] },
      ]),
    ).toEqual([{ name: 'e2e', url: 'https://example.test/pr/e2e', pulls: [1, 2] }]);
  });

  it('a job that is red on one pull request only is its own failure', () => {
    expect(
      sharedRedOf([
        { id: 1, red: [red('e2e')], files: ['a.ts'] },
        { id: 2, red: [], files: ['b.ts'] },
      ]),
    ).toEqual([]);
  });

  it('pull requests that touch the same file may share a real failure: no verdict', () => {
    expect(
      sharedRedOf([
        { id: 1, red: [red('e2e')], files: ['a.ts', 'x.ts'] },
        { id: 2, red: [red('e2e')], files: ['x.ts'] },
      ]),
    ).toEqual([]);
  });
});

describe('baseVerdict with a required check skipped on the base tip (#1500)', () => {
  const runs = [run('ci', 'success'), run('e2e', 'skipped')];

  it('is unknown when the check ran red on a pull request', () => {
    expect(baseVerdict(['ci', 'e2e'], runs, () => ['e2e'])).toEqual({
      state: 'unknown',
      failed: [],
    });
  });

  it('stays green when no pull request is red in it', () => {
    expect(baseVerdict(['ci', 'e2e'], runs, () => ['lint']).state).toBe('green');
    expect(baseVerdict(['ci', 'e2e'], runs).state).toBe('green');
  });

  it('does not read the pull requests when the base is not green', () => {
    const state = baseVerdict(['ci'], [run('ci', 'failure')], () => {
      throw new Error('not read');
    });
    expect(state.state).toBe('red');
  });
});
