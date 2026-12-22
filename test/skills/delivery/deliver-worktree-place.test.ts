// deliver: `issueWorktrees().place` frees a branch held by a clean worktree of the old layout, fetches one at a time and
// repeats a failed fetch once, and stores left-over changes in a named stash (#1833); against a real temporary repository.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { issueWorktrees } from '../../../skills/delivery/deliver/scripts/loop/worktree.mts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

describe('issueWorktrees.place', () => {
  let base: string;
  let root: string;
  let head: string;
  const path0 = process.env.PATH;

  beforeAll(() => {
    base = realpathSync(mkdtempSync(path.join(tmpdir(), 'place-wt-')));
    const origin = path.join(base, 'origin.git');
    git(base, 'init', '--quiet', '--bare', '-b', 'main', origin);
    root = path.join(base, 'repo');
    git(base, 'clone', '--quiet', origin, root);
    git(root, 'config', 'user.email', 't@example.com');
    git(root, 'config', 'user.name', 't');
    writeFileSync(path.join(root, 'a.txt'), 'a\n');
    git(root, 'add', 'a.txt');
    git(root, 'commit', '--quiet', '-m', 'init');
    git(root, 'push', '--quiet', 'origin', 'HEAD:main');
    git(root, 'checkout', '--quiet', '-b', 'feat/12-x');
    git(root, 'commit', '--quiet', '--allow-empty', '-m', 'work');
    git(root, 'push', '--quiet', 'origin', 'feat/12-x');
    head = git(root, 'rev-parse', 'HEAD');
    git(root, 'checkout', '--quiet', 'main');
    git(root, 'branch', '--quiet', '-D', 'feat/12-x');
  });
  afterEach(() => {
    process.env.PATH = path0;
  });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  /** A `git` on the PATH that runs `script` for a fetch before the real git. */
  function shim(name: string, script: string): string {
    const bin = path.join(base, `bin-${name}`);
    mkdirSync(bin);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(
      path.join(bin, 'git'),
      `#!/bin/sh\nif [ "$1" = fetch ]; then\n${script}\nfi\nexec ${real} "$@"\n`,
    );
    chmodSync(path.join(bin, 'git'), 0o755);
    process.env.PATH = `${bin}:${path0}`;
    return bin;
  }

  it('frees a branch held by a clean worktree outside .worktrees, and keeps one with unsaved work', async () => {
    const old = `${root}-wt-30`;
    git(root, 'worktree', 'add', '--quiet', '-B', 'feat/12-x', old, head);
    const worktrees = issueWorktrees(root);
    const placed = await worktrees.place(30, 'feat/12-x', head);
    expect(placed).toEqual({ dir: path.join(root, '.worktrees', 'wt-30') });
    expect(existsSync(old)).toBe(false);
    expect(git(root, 'rev-parse', '--abbrev-ref', 'feat/12-x')).toBe('feat/12-x');
    await worktrees.remove(30);

    git(root, 'worktree', 'add', '--quiet', '-B', 'feat/12-x', old, head);
    writeFileSync(path.join(old, 'a.txt'), 'unsaved\n');
    const kept = await worktrees.place(31, 'feat/12-x', head);
    expect(kept).toEqual({ needsYou: expect.stringContaining(old) });
    expect(existsSync(old)).toBe(true);
    git(root, 'worktree', 'remove', '--force', old);
    await worktrees.remove(31);
  });

  it('never fetches twice at once in one checkout', async () => {
    const trace = path.join(base, 'trace');
    shim('lock', `echo start >> ${trace}\nsleep 0.3\necho end >> ${trace}`);
    const worktrees = issueWorktrees(root);
    const both = await Promise.all([worktrees.place(32, 'main'), worktrees.place(33, 'main')]);
    expect(both.every((placed) => 'dir' in placed)).toBe(true);
    expect(readFileSync(trace, 'utf8').trim().split('\n')).toEqual([
      'start',
      'end',
      'start',
      'end',
    ]);
    await worktrees.remove(32);
    await worktrees.remove(33);
  });

  it('repeats a failed fetch once, then names the fatal or error line of git', async () => {
    const marker = path.join(base, 'failed-once');
    shim(
      'retry',
      `[ -e ${marker} ] || { touch ${marker}; echo 'error: cannot lock ref' >&2; exit 1; }`,
    );
    const worktrees = issueWorktrees(root, undefined, 10);
    expect(await worktrees.place(34, 'main')).toEqual({ dir: expect.stringContaining('wt-34') });
    await worktrees.remove(34);

    shim(
      'always',
      `echo 'From https://example.test/x' >&2\necho 'fatal: unable to access' >&2\nexit 1`,
    );
    const failed = await worktrees.place(35, 'main');
    expect(failed).toEqual({
      needsYou: expect.stringMatching(/git fetch: fatal: unable to access$/),
    });
  });

  it('stores changed files in a named stash and starts; unpushed commits still block', async () => {
    const logs: string[] = [];
    const worktrees = issueWorktrees(root, (text) => logs.push(text));
    const { dir } = (await worktrees.place(36, 'main')) as { dir: string };
    writeFileSync(path.join(dir, 'a.txt'), 'left\n');
    writeFileSync(path.join(dir, 'new.txt'), 'new\n');
    expect(await worktrees.place(36, 'main')).toEqual({ dir });
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(git(dir, 'stash', 'list')).toContain('deliver: left by an earlier session of #36');
    expect(logs.some((line) => line.includes('#36') && line.includes('stash@{0}'))).toBe(true);

    git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'local');
    expect(await worktrees.place(36, 'main')).toEqual({
      needsYou: expect.stringMatching(/wt-36 holds 1 unpushed commit/),
    });
  });
});
