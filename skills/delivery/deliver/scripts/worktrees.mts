// The worktrees of the loop (`<repo>/.worktrees/wt-<nr>` and `wt-<nr>-review`; before #1506 `<repo>-wt-<nr>` beside the
// checkout) are removed after the merge. A worktree with uncommitted changes or a
// commit that is on no remote is never removed; it is kept and named.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type Removal = { dir: string; removed: boolean; reason?: string };

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/**
 * A squash merge leaves local commits that no remote ref contains (and a pruned branch leaves none to compare).
 * The work has landed when every file the worktree changed since the merge base has the same content on a remote ref.
 */
function landed(dir: string): boolean {
  const refs = git(dir, 'for-each-ref', '--format=%(refname)', 'refs/remotes')
    .split('\n')
    .filter(Boolean);
  for (const ref of refs) {
    if (ref.endsWith('/HEAD')) continue;
    try {
      const mergeBase = git(dir, 'merge-base', ref, 'HEAD');
      const files = git(dir, 'diff', '--name-only', '-z', mergeBase, 'HEAD')
        .split('\0')
        .filter(Boolean);
      if (files.length === 0) continue; // only empty commits: nothing proves they landed
      git(dir, 'diff', '--quiet', ref, 'HEAD', '--', ...files);
      return true;
    } catch {
      // differs on this ref, or no merge base: try the next one
    }
  }
  return false;
}

/** The screenshots of a worker (`implementation`, runner contract): never committed, kept out of the removal check (#1844). */
const PROOF = '.agents/proof/';

/** Why a worktree must stay (uncommitted changes, commits on no remote, unreadable), else `undefined`. */
export function unsafeReason(dir: string): string | undefined {
  try {
    const changed = git(dir, 'status', '--porcelain', '--untracked-files=all')
      .split('\n')
      .filter((line) => line && !(line.startsWith('?? ') && line.slice(3).startsWith(PROOF)));
    if (changed.length) return 'uncommitted changes';
    const unpushed = Number(git(dir, 'rev-list', '--count', 'HEAD', '--not', '--remotes'));
    if (unpushed > 0 && !landed(dir))
      return `${unpushed} unpushed commit${unpushed === 1 ? '' : 's'}`;
    return undefined;
  } catch {
    // when the state cannot be read, nothing is deleted
    return 'state unreadable';
  }
}

/** Removes one worktree unless it holds work that is not pushed; `dryRun` only says what would happen. */
export function removeWorktree(root: string, dir: string, dryRun = false): Removal {
  const reason = unsafeReason(dir);
  if (reason) return { dir, removed: false, reason };
  if (dryRun) return { dir, removed: true };
  try {
    git(root, 'worktree', 'remove', '--force', dir);
    return { dir, removed: true };
  } catch (error) {
    const text = String((error as { stderr?: string }).stderr || (error as Error).message);
    return { dir, removed: false, reason: `not removed: ${text.trim().split('\n')[0]}` };
  }
}

/** The folder of the worktrees of the loop, the same one poimen uses. */
export const worktreesDir = (root: string): string => path.join(root, '.worktrees');

/** The worktree `<root>/.worktrees/wt-<name>`; the folder is kept out of `git status` before the first one. */
export function worktreePath(root: string, name: string | number): string {
  ensureWorktreesExcluded(root);
  ensureProofExcluded(root);
  return path.join(worktreesDir(root), `wt-${name}`);
}

/** Adds `/.worktrees/` to `.git/info/exclude` unless an ignore rule covers the folder already (written once). */
export function ensureWorktreesExcluded(root: string): void {
  try {
    mkdirSync(worktreesDir(root), { recursive: true });
  } catch {
    // an unreadable checkout has no worktree to hide
    return;
  }
  excludeOnce(root, '/.worktrees/', '.worktrees/wt-x');
}

/** Adds `/.agents/proof/` to `.git/info/exclude` unless an ignore rule covers it already (written once, #1844). */
export function ensureProofExcluded(root: string): void {
  excludeOnce(root, `/${PROOF}`, `${PROOF}wt-x`);
}

/** Appends `entry` to the exclude file of the common git dir unless `probe` is ignored or the entry is there. */
function excludeOnce(root: string, entry: string, probe: string): void {
  try {
    try {
      git(root, 'check-ignore', '--quiet', probe);
      return;
    } catch {
      // not ignored yet
    }
    const exclude = path.resolve(root, git(root, 'rev-parse', '--git-path', 'info/exclude'));
    mkdirSync(path.dirname(exclude), { recursive: true });
    const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
    // a bare clone: check-ignore fails there, so the file itself says whether the entry exists
    if (text.split(/\r?\n/).some((line) => line.trim() === entry)) return;
    appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}${entry}\n`);
  } catch {
    // an unreadable checkout has nothing to hide
  }
}
