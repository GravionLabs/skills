// deliver: removal of the worktrees of the loop (worktrees.mts, #1450): after a merge. A worktree with an unpushed commit or uncommitted changes is kept and named.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ensureProofExcluded,
  ensureWorktreesExcluded,
  removeWorktree,
  worktreePath,
} from '../../../skills/delivery/deliver/scripts/worktrees.mts';
import { issueWorktrees } from '../../../skills/delivery/deliver/scripts/loop/worktree.mts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

let base: string;
let root: string;
const add = (name: string) => {
  const dir = `${root}-wt-${name}`;
  git(root, 'worktree', 'add', '--quiet', '--detach', dir, 'origin/main');
  return dir;
};

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), 'wt-')));
  const origin = path.join(base, 'origin.git');
  git(base, 'init', '--quiet', '--bare', '-b', 'main', origin);
  root = path.join(base, 'repo');
  git(base, 'clone', '--quiet', origin, root);
  for (const [k, v] of [
    ['user.email', 't@example.com'],
    ['user.name', 't'],
  ] as const)
    git(root, 'config', k, v);
  git(root, 'commit', '--quiet', '--allow-empty', '-m', 'init');
  git(root, 'push', '--quiet', 'origin', 'HEAD:main');
  git(root, 'fetch', '--quiet', 'origin');
});

describe('worktrees below .worktrees/ (#1506)', () => {
  const addBelow = (name: string) => {
    const dir = worktreePath(root, name);
    git(root, 'worktree', 'add', '--quiet', '--detach', dir, 'origin/main');
    return dir;
  };

  it('creates below .worktrees, writes the exclude once and keeps git status clean', () => {
    const dir = addBelow('5');
    expect(dir).toBe(path.join(root, '.worktrees', 'wt-5'));
    ensureWorktreesExcluded(root);
    addBelow('5-review');
    const exclude = readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
    expect(exclude.split('/.worktrees/').length - 1).toBe(1);
    expect(git(root, 'status', '--porcelain')).toBe('');
  });

  it('writes the exclude once in a bare clone, where git check-ignore fails', () => {
    const bare = path.join(base, 'bare.git');
    git(base, 'clone', '--quiet', '--bare', path.join(base, 'origin.git'), bare);
    worktreePath(bare, '1');
    worktreePath(bare, '2');
    ensureWorktreesExcluded(bare);
    const exclude = readFileSync(path.join(bare, 'info', 'exclude'), 'utf8');
    expect(exclude.split('/.worktrees/').length - 1).toBe(1);
  });

  it('writes no exclude when .gitignore covers .worktrees', () => {
    writeFileSync(path.join(root, '.gitignore'), '.worktrees\n');
    ensureWorktreesExcluded(root);
    expect(readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8')).not.toContain(
      '.worktrees',
    );
  });
});

describe('proof screenshots below .agents/proof/ (#1844)', () => {
  it('writes the proof exclude once and keeps the screenshots out of git status', () => {
    const dir = worktreePath(root, '7');
    git(root, 'worktree', 'add', '--quiet', '--detach', dir, 'origin/main');
    ensureProofExcluded(root);
    mkdirSync(path.join(dir, '.agents', 'proof', 'feat-7'), { recursive: true });
    writeFileSync(path.join(dir, '.agents', 'proof', 'feat-7', 'after.png'), 'x');
    const exclude = readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
    expect(exclude.split('/.agents/proof/').length - 1).toBe(1);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });

  it('writes no proof exclude when .gitignore covers .agents/proof/', () => {
    writeFileSync(path.join(root, '.gitignore'), '.agents/proof/\n');
    ensureProofExcluded(root);
    expect(readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8')).not.toContain(
      '.agents/proof',
    );
  });

  it('removes a merged worktree whose only extra files are proof screenshots', () => {
    const dir = add('10');
    mkdirSync(path.join(dir, '.agents', 'proof', 'feat-10'), { recursive: true });
    writeFileSync(path.join(dir, '.agents', 'proof', 'feat-10', 'before.png'), 'x');
    expect([removeWorktree(root, dir)][0]).toMatchObject({ removed: true });
    expect(existsSync(dir)).toBe(false);
  });

  it('keeps a worktree with proof screenshots and any other untracked file', () => {
    const dir = add('11');
    mkdirSync(path.join(dir, '.agents', 'proof', 'feat-11'), { recursive: true });
    writeFileSync(path.join(dir, '.agents', 'proof', 'feat-11', 'before.png'), 'x');
    writeFileSync(path.join(dir, 'notes.txt'), 'x');
    expect([removeWorktree(root, dir)][0]).toMatchObject({
      removed: false,
      reason: 'uncommitted changes',
    });
    expect(existsSync(dir)).toBe(true);
  });
});

describe('issueWorktrees().mergeBase after a retarget (ADR 0030)', () => {
  /** Commits `file` with `text` on top of `from` in the checkout and pushes it to `branch`; returns the commit. */
  const commit = (from: string, branch: string, file: string, text: string) => {
    git(root, 'checkout', '--quiet', '--detach', from);
    writeFileSync(path.join(root, file), text);
    git(root, 'add', file);
    git(root, 'commit', '--quiet', '-m', `${branch}: ${file}`);
    git(root, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
    git(root, 'fetch', '--quiet', 'origin');
    return git(root, 'rev-parse', 'HEAD');
  };
  const onOrigin = (branch: string) =>
    git(root, 'ls-remote', 'origin', `refs/heads/${branch}`).split('\t')[0];

  it('merges origin/<base> into the branch with a merge commit and pushes it', async () => {
    const head = commit('origin/main', 'feat/5-x', 'a.txt', 'a');
    const tip = commit('origin/main', 'release/next', 'b.txt', 'b');
    const worktrees = issueWorktrees(root, () => {}, 0);
    const merged = await worktrees.mergeBase(5, 'feat/5-x', head, 'release/next');
    expect(merged).toEqual({ head: onOrigin('feat/5-x') });
    const pushed = (merged as { head: string }).head;
    expect(git(root, 'rev-list', '--parents', '-n', '1', pushed).split(' ').slice(1)).toEqual([
      head,
      tip,
    ]);
    expect(await worktrees.contains(5, pushed, tip)).toBe(true);
    expect(await worktrees.contains(5, head, tip)).toBe(false);
  });

  it('pushes a new commit when the branch holds the base already', async () => {
    const tip = commit('origin/main', 'release/next', 'b.txt', 'b');
    const head = commit(tip, 'feat/5-x', 'a.txt', 'a');
    const merged = await issueWorktrees(root, () => {}, 0).mergeBase(
      5,
      'feat/5-x',
      head,
      'release/next',
    );
    const pushed = onOrigin('feat/5-x');
    expect(merged).toEqual({ head: pushed });
    expect(git(root, 'rev-parse', `${pushed}^`)).toBe(head);
  });

  it('on a conflict aborts the merge, leaves the worktree clean, pushes nothing and reports it', async () => {
    const head = commit('origin/main', 'feat/5-x', 'f.txt', 'mine');
    commit('origin/main', 'release/next', 'f.txt', 'theirs');
    const merged = await issueWorktrees(root, () => {}, 0).mergeBase(
      5,
      'feat/5-x',
      head,
      'release/next',
    );
    expect(merged).toEqual({
      conflict: 'merging origin/release/next into feat/5-x conflicts in: f.txt',
    });
    const dir = worktreePath(root, 5);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(head);
    expect(onOrigin('feat/5-x')).toBe(head);
  });
});

describe('removeWorktree', () => {
  it('keeps a worktree with an unpushed commit and names it', () => {
    const dir = add('3');
    git(
      dir,
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'wip',
    );
    const results = [removeWorktree(root, dir)];
    expect(results).toEqual([{ dir, removed: false, reason: '1 unpushed commit' }]);
    expect(existsSync(dir)).toBe(true);
  });

  it('keeps a worktree with uncommitted changes', () => {
    const dir = add('4');
    writeFileSync(path.join(dir, 'new.txt'), 'x');
    expect([removeWorktree(root, dir)][0]).toMatchObject({
      removed: false,
      reason: 'uncommitted changes',
    });
  });

  it('removes a worktree whose commit is pushed', () => {
    const dir = add('5');
    git(
      dir,
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'done',
    );
    git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/feat/5-x');
    expect([removeWorktree(root, dir)][0]).toMatchObject({ removed: true });
    expect(existsSync(dir)).toBe(false);
  });

  it('removes a worktree whose work was squash-merged and whose branch is gone', () => {
    const dir = add('9');
    writeFileSync(path.join(dir, 'f.txt'), 'x');
    git(dir, 'add', '.');
    git(
      dir,
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      'commit',
      '--quiet',
      '-m',
      'wip',
    );
    // the squash commit on main carries the same content; the branch itself was never pushed or was pruned
    writeFileSync(path.join(root, 'f.txt'), 'x');
    git(root, 'add', '.');
    git(root, 'commit', '--quiet', '-m', 'squash');
    git(root, 'push', '--quiet', 'origin', 'HEAD:main');
    git(root, 'fetch', '--quiet', 'origin');
    expect([removeWorktree(root, dir)][0]).toMatchObject({ removed: true });
    expect(existsSync(dir)).toBe(false);
  });

  it('lists and removes nothing with dryRun', () => {
    const dir = add('6');
    const results = [removeWorktree(root, dir, true)];
    expect(results).toEqual([{ dir, removed: true }]);
    expect(existsSync(dir)).toBe(true);
  });
});
