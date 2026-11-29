// What a run of deliver-lead leaves behind after a merge the tracker confirms (#1259): the worktrees of its finished
// workers and its branches. The loop's `cleanup` (run-repository.mts) forces the removal of worktrees it named itself;
// here a host made them, so nothing is forced or unlocked and everything that may hold work stays and is named. The
// caller passes only worker handles and branch names the events of its run record.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { Pull } from '../../deliver/scripts/tracker.mts';

export type Leftovers = {
  /** The checkout of the lead: its own worktree is never removed. */
  cwd: string;
  /** The handles of the run's finished workers. Claude Code: `<handle>` works in `.claude/worktrees/agent-<handle>`. */
  handles: string[];
  /** The handles of workers that may still work: their worktrees stay and are named. */
  unfinished?: string[];
  /** Local branches the run created. */
  branches: string[];
  /** The commits and refs that hold the merged work: a commit none of them contains is not merged. */
  merged: string[];
  /** Branches that are never removed: the base and the default branch. */
  keep: string[];
  /** The remote branch of the merged pull request, when the run created it; `head` is the commit that was merged. */
  remote?: { pull: Pull; head: string; drop: (pull: Pull) => void };
};

const HANDLE = /^[A-Za-z0-9_-]+$/;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

const why = (error: unknown): string =>
  String((error as { stderr?: string }).stderr || (error as Error).message || error)
    .trim()
    .split('\n')[0]!
    .replace(/`/g, "'");

type Worktree = { path: string; branch?: string; locked?: string };

function worktrees(cwd: string): Worktree[] {
  return git(cwd, 'worktree', 'list', '--porcelain')
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const value = (key: string) =>
        lines.find((line) => line === key || line.startsWith(`${key} `))?.slice(key.length + 1);
      return {
        path: value('worktree') ?? '',
        branch: value('branch')?.replace(/^refs\/heads\//, ''),
        locked: value('locked'),
      };
    })
    .filter((found) => found.path);
}

const real = (file: string): string => {
  try {
    return realpathSync(file);
  } catch {
    return path.resolve(file);
  }
};

/** The commit of the local branch; `undefined` when there is no such branch. */
export function localTip(cwd: string, branch: string): string | undefined {
  try {
    return git(cwd, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
  } catch {
    return undefined;
  }
}

/** The commit of the branch on `origin` now; `undefined` when it is not there. Throws when `origin` cannot be read. */
export function remoteTip(cwd: string, branch: string): string | undefined {
  const ref = `refs/heads/${branch}`;
  return git(cwd, 'ls-remote', 'origin', ref)
    .split(/\r?\n/)
    .map((line) => line.split('\t'))
    .find(([, name]) => name === ref)?.[0];
}

const contained = (cwd: string, commit: string, merged: string[]): boolean =>
  merged.some((ref) => {
    try {
      git(cwd, 'merge-base', '--is-ancestor', commit, ref);
      return true;
    } catch {
      return false;
    }
  });

const UNMERGED = 'holds commits the merge does not contain';

/**
 * Removes what is safe to remove and returns what stays, each with its reason. What is gone already is no entry, so a
 * repeated call is safe. Never throws.
 */
export function removeLeftovers(input: Leftovers): string[] {
  const { cwd, merged, keep } = input;
  const kept: string[] = [];
  let main = '';
  let own = '';
  try {
    main = worktrees(cwd)[0]!.path;
    own = real(git(cwd, 'rev-parse', '--show-toplevel'));
  } catch (error) {
    return [`nothing removed: ${why(error)}`];
  }
  const branches = new Set(input.branches);
  /** A path below the main checkout, as short as it is clear. */
  const shown = (file: string) => {
    const below = path.relative(real(main), real(file));
    return below && !below.startsWith('..') ? below.replaceAll('\\', '/') : file;
  };
  const unfinished = new Set(input.unfinished);

  for (const handle of new Set([...input.handles, ...unfinished])) {
    if (!HANDLE.test(handle)) continue;
    const name = `.claude/worktrees/agent-${handle}`;
    try {
      const found = worktrees(cwd)
        .slice(1)
        .find((one) => one.path.replaceAll('\\', '/').endsWith(`/${name}`));
      if (found && real(found.path) === own) continue;
      // the branch the harness made the worktree on: handled like every branch, also when the worktree stays
      if (!unfinished.has(handle)) branches.add(`worktree-agent-${handle}`);
      if (found) {
        const stays = (reason: string) => kept.push(`worktree ${shown(found.path)} (${reason})`);
        if (unfinished.has(handle)) {
          stays('its worker is not known to have ended');
          continue;
        }
        // the harness locks the worktree of an agent it still holds: it is never unlocked here
        if (found.locked !== undefined) {
          stays(`locked${found.locked ? `: ${found.locked}` : ''}`);
          continue;
        }
        if (
          git(
            found.path,
            'status',
            '--porcelain',
            '--untracked-files=all',
            '--ignore-submodules=none',
          )
        ) {
          stays('uncommitted changes');
          continue;
        }
        if (!contained(cwd, git(found.path, 'rev-parse', 'HEAD'), merged)) {
          stays(UNMERGED);
          continue;
        }
        // without --force: git refuses what became dirty or locked meanwhile
        git(main, 'worktree', 'remove', found.path);
      }
    } catch (error) {
      kept.push(`worktree ${name} (${why(error)})`);
    }
  }

  for (const branch of branches) {
    if (keep.includes(branch)) continue;
    try {
      const tip = localTip(cwd, branch);
      if (!tip) continue;
      const holder = worktrees(cwd).find((one) => one.branch === branch);
      const reason = holder
        ? `checked out in ${shown(holder.path)}`
        : contained(cwd, tip, merged)
          ? undefined
          : UNMERGED;
      if (reason) kept.push(`branch ${branch} (${reason})`);
      else git(cwd, 'branch', '--quiet', '-D', branch);
    } catch (error) {
      kept.push(`branch ${branch} (${why(error)})`);
    }
  }

  const remote = input.remote;
  if (remote && !keep.includes(remote.pull.branch)) {
    const { branch } = remote.pull;
    try {
      const tip = remoteTip(cwd, branch);
      if (tip && tip !== remote.head) kept.push(`remote branch ${branch} (${UNMERGED})`);
      else if (tip) {
        remote.drop(remote.pull);
        // the tracker's removal reports nothing: the remote says whether the branch is gone
        if (remoteTip(cwd, branch)) kept.push(`remote branch ${branch} (still there)`);
      }
    } catch (error) {
      kept.push(`remote branch ${branch} (${why(error)})`);
    }
  }
  return kept;
}
