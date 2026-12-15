// deliver: removal of the worktrees of the loop (worktrees.mts, #1450): after a merge, at the end of a run and by
// `--clean`. A worktree with an unpushed commit or uncommitted changes is kept and named.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  describeSweep,
  ensureWorktreesExcluded,
  issueOfWorktree,
  sweepWorktrees,
  worktreePath,
} from '../../../skills/delivery/deliver/scripts/worktrees.mts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const LOOP = path.resolve('skills/delivery/deliver/scripts/deliver-loop-old.mts');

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

  it('sweeps old and new worktrees, keeping a dirty one of each', () => {
    const oldClean = add('6');
    const oldDirty = add('7');
    const newClean = addBelow('6');
    const newDirty = addBelow('7');
    writeFileSync(path.join(oldDirty, 'x.txt'), 'x');
    writeFileSync(path.join(newDirty, 'x.txt'), 'x');
    const results = sweepWorktrees(root);
    expect(
      results
        .filter((r) => r.removed)
        .map((r) => r.dir)
        .sort(),
    ).toEqual([oldClean, newClean].sort());
    expect(results.filter((r) => !r.removed).map((r) => r.reason)).toEqual([
      'uncommitted changes',
      'uncommitted changes',
    ]);
    expect(issueOfWorktree(root, newDirty)).toBe(7);
    expect(issueOfWorktree(root, oldDirty)).toBe(7);
    expect(issueOfWorktree(root, path.join(root, '.worktrees', 'wt-8-review'))).toBe(8);
    expect(issueOfWorktree(root, path.join(root, '.worktrees', 'wt-retro'))).toBeUndefined();
  });
});

describe('sweepWorktrees', () => {
  it('removes the worktrees of an issue and no other', () => {
    const one = add('1');
    const review = add('1-review');
    const two = add('2');
    const results = sweepWorktrees(root, { want: (nr) => nr === 1 });
    expect(results.map((r) => r.removed)).toEqual([true, true]);
    expect(existsSync(one) || existsSync(review)).toBe(false);
    expect(existsSync(two)).toBe(true);
  });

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
    const results = sweepWorktrees(root);
    expect(results).toEqual([{ dir, removed: false, reason: '1 unpushed commit' }]);
    expect(existsSync(dir)).toBe(true);
    expect(describeSweep(results)[0]).toContain(`worktree kept: ${dir} (1 unpushed commit)`);
  });

  it('keeps a worktree with uncommitted changes', () => {
    const dir = add('4');
    writeFileSync(path.join(dir, 'new.txt'), 'x');
    expect(sweepWorktrees(root)[0]).toMatchObject({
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
    expect(sweepWorktrees(root)[0]).toMatchObject({ removed: true });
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
    expect(sweepWorktrees(root)[0]).toMatchObject({ removed: true });
    expect(existsSync(dir)).toBe(false);
  });

  it('lists and removes nothing with dryRun', () => {
    const dir = add('6');
    const results = sweepWorktrees(root, { dryRun: true });
    expect(results).toEqual([{ dir, removed: true }]);
    expect(describeSweep(results, true)[0]).toBe(`would remove worktree ${dir}`);
    expect(existsSync(dir)).toBe(true);
  });
});

describe('deliver-loop --clean', () => {
  const clean = (...args: string[]) =>
    spawnSync(process.execPath, [LOOP, '--clean', ...args], { cwd: root, encoding: 'utf8' });

  it('--dry-run lists without removing', () => {
    const dir = add('7');
    const out = clean('--dry-run');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(`would remove worktree ${dir}`);
    expect(existsSync(dir)).toBe(true);
  });

  it('removes the worktrees of earlier runs', () => {
    const dir = add('8');
    const out = clean();
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(`removed worktree ${dir}`);
    expect(existsSync(dir)).toBe(false);
  });
});
