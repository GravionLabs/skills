// The one worktree of an issue (`<root>/.worktrees/wt-<nr>`, #1770): the worker and the review of the issue use it in
// turn. Before each session it is put at the commit the session starts from. Unpushed commits are never thrown away:
// the issue then needs a person, and the reason names the worktree. Changed files are stored in a named stash (#1833).
// A clean worktree of the old layout that holds the issue's branch is removed. Only a merge removes the issue's own
// worktree, through `removeWorktree`, which keeps a worktree with work that is not pushed.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { removeWorktree, worktreePath, worktreesDir } from '../worktrees.mts';

/** The worktree, or why a person has to look at it. */
export type Placed = { dir: string } | { needsYou: string };

export type IssueWorktrees = {
  /**
   * The worktree of `issue` at the tip of `branch` on origin; with `commit`, on a local `branch` at exactly that
   * commit (the head of the pull request).
   */
  place(issue: number, branch: string, commit?: string): Promise<Placed>;
  /**
   * Whether `head` changes the same lines against `origin/<base>` as `approved` did (#1804), with the same three lines
   * of context around each hunk; only line numbers aside: a merge of the base changed no line of the approved diff. The
   * same lines at another place differ in their context. An error answers no.
   */
  sameDiff(
    dir: string,
    base: string,
    approved: string,
    head: string,
    /** The base the approval was made against when not `base` (a stacked pull request, ADR 0030). */
    approvedBase?: string,
  ): Promise<boolean>;
  /**
   * Merges `origin/<base>` into `branch` at `head` and pushes it with a plain `git push` (ADR 0030), never a rebase or a
   * force-push; a head that holds the base already gets an empty commit. A conflict aborts the merge.
   */
  mergeBase(
    issue: number,
    branch: string,
    head: string,
    base: string,
  ): Promise<{ head: string } | { conflict: string } | { needsYou: string }>;
  /** Whether `head` contains `commit` (`git merge-base --is-ancestor`); an error answers no. */
  contains(issue: number, head: string, commit: string): Promise<boolean>;
  /** The changed files (`--name-status`) and the diff of `head` against `origin/<base>`; undefined on an error. */
  changes(
    dir: string,
    base: string,
    head: string,
  ): Promise<{ files: string; diff: string } | undefined>;
  /** Removes the worktree after the merge; returns why it was kept. */
  remove(issue: number): Promise<string | undefined>;
};

/** The timeout of one git call; a fetch of a large repository may take a while. */
export const GIT_TIMEOUT_MS = 5 * 60_000;

const git = (cwd: string, ...args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, encoding: 'utf8', timeout: GIT_TIMEOUT_MS },
      (error, stdout, stderr) => {
        if (error) {
          // git's progress output comes first: the cause is the `fatal:` or `error:` line
          const lines = String(stderr).trim().split('\n');
          const cause = lines.find((line) => /^(fatal|error):/.test(line)) ?? lines[0];
          reject(new Error(`git ${args[0]}: ${cause || error.message}`));
        } else resolve(String(stdout).trim());
      },
    );
  });

/** The fetches of one checkout run one at a time: parallel runs fail on a ref lock (#1833). */
const fetching = new Map<string, Promise<unknown>>();

/** The fetch of `root`, after the earlier ones of that checkout; once more after `pauseMs` when it failed. */
function fetchOnce(root: string, pauseMs: number, cwd: string, ...refs: string[]): Promise<string> {
  const run = async () => {
    try {
      return await git(cwd, 'fetch', 'origin', ...refs);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
      return git(cwd, 'fetch', 'origin', ...refs);
    }
  };
  const turn = (fetching.get(root) ?? Promise.resolve()).then(run, run);
  fetching.set(
    root,
    turn.catch(() => undefined),
  );
  return turn;
}

/** The directory of the worktree that has `branch` checked out, other than `except`. */
async function holder(root: string, branch: string, except: string): Promise<string | undefined> {
  let dir = '';
  for (const line of (await git(root, 'worktree', 'list', '--porcelain')).split('\n')) {
    if (line.startsWith('worktree ')) dir = line.slice('worktree '.length);
    else if (line === `branch refs/heads/${branch}` && dir !== except) return dir;
  }
  return undefined;
}

/** Why the worktree holds work that a checkout would lose: commits on no remote. */
async function unsaved(dir: string, branch?: string): Promise<string | undefined> {
  const heads = ['HEAD'];
  if (branch && (await git(dir, 'branch', '--list', branch))) heads.push(`refs/heads/${branch}`);
  for (const head of heads) {
    const count = Number(await git(dir, 'rev-list', '--count', head, '--not', '--remotes'));
    if (count > 0) return `${count} unpushed commit${count === 1 ? '' : 's'} on ${head}`;
  }
  return undefined;
}

/** The worktrees of the issues of the checkout `root`. */
export function issueWorktrees(
  root: string,
  log: (text: string) => void = () => undefined,
  pauseMs = 5_000,
): IssueWorktrees {
  const worktrees: IssueWorktrees = {
    async place(issue, branch, commit) {
      const dir = worktreePath(root, issue);
      try {
        const target = commit ?? `origin/${branch}`;
        await fetchOnce(root, pauseMs, root, branch);
        if (!existsSync(dir)) await git(root, 'worktree', 'add', '--detach', dir, target);
        if (await git(dir, 'status', '--porcelain', '--untracked-files=no')) {
          // left by a session the loop stopped: kept recoverable, the issue does not wait for a person
          await git(
            dir,
            'stash',
            'push',
            '--include-untracked',
            '-m',
            `deliver: left by an earlier session of #${issue}`,
          );
          log(
            `#${issue} changed files of ${dir} are in ${(await git(dir, 'stash', 'list', '-1')).split(':')[0]}`,
          );
        }
        const why = await unsaved(dir, commit && branch);
        if (why)
          return {
            needsYou: `the worktree ${dir} holds ${why}: save or remove that work`,
          };
        await git(dir, 'checkout', '--detach', target);
        if (commit) {
          // a worktree of the old layout (`<repo>-wt-<nr>`) may still hold the branch
          const held = await holder(root, branch, dir);
          if (held && held !== root && path.dirname(held) !== worktreesDir(root)) {
            const kept = removeWorktree(root, held);
            if (!kept.removed)
              return {
                needsYou: `the worktree ${held} holds the branch ${branch}: ${kept.reason}`,
              };
            log(`#${issue} removed the clean worktree ${held} that held ${branch}`);
          }
          // the worker continues the branch of the pull request; nothing on it is lost (checked above)
          await git(dir, 'checkout', '-B', branch, commit);
          await git(dir, 'branch', '--set-upstream-to', `origin/${branch}`);
        }
        return { dir };
      } catch (error) {
        return {
          needsYou: `the worktree ${dir} could not be prepared: ${(error as Error).message}`,
        };
      }
    },

    async sameDiff(dir, base, approved, head, approvedBase = base) {
      const changes = async (commit: string, against: string) =>
        (await git(dir, 'diff', '--no-color', `origin/${against}...${commit}`))
          .split('\n')
          .filter((line) => !line.startsWith('index '))
          // the line numbers of a hunk move with the base; its function context stays
          .map((line) => line.replace(/^@@ [^@]* @@/, '@@'))
          .join('\n');
      try {
        await fetchOnce(root, pauseMs, dir, ...new Set([base, approvedBase]));
        return (await changes(approved, approvedBase)) === (await changes(head, base));
      } catch {
        return false;
      }
    },

    async mergeBase(issue, branch, head, base) {
      const placed = await worktrees.place(issue, branch, head);
      if ('needsYou' in placed) return placed;
      const { dir } = placed;
      try {
        await fetchOnce(root, pauseMs, dir, base);
        try {
          await git(dir, 'merge', '--no-ff', '--no-edit', `origin/${base}`);
        } catch (error) {
          const files = await git(dir, 'diff', '--name-only', '--diff-filter=U');
          await git(dir, 'merge', '--abort').catch(() => undefined);
          if (!files) throw error;
          return { conflict: `merging origin/${base} into ${branch} conflicts in: ${files}` };
        }
        // checks of the head must run after the retarget: a head that holds the base gets a new commit
        if ((await git(dir, 'rev-parse', 'HEAD')) === head)
          await git(dir, 'commit', '--allow-empty', '-m', `chore: merge ${base} (#${issue})`);
        await git(dir, 'push');
        return { head: await git(dir, 'rev-parse', 'HEAD') };
      } catch (error) {
        return {
          needsYou: `the merge of ${base} into ${branch} failed: ${(error as Error).message}`,
        };
      }
    },

    async contains(issue, head, commit) {
      try {
        await git(worktreePath(root, issue), 'merge-base', '--is-ancestor', commit, head);
        return true;
      } catch {
        return false;
      }
    },

    async changes(dir, base, head) {
      try {
        await fetchOnce(root, pauseMs, dir, base);
        const range = `origin/${base}...${head}`;
        return {
          files: await git(dir, 'diff', '--name-status', range),
          diff: await git(dir, 'diff', '--no-color', range),
        };
      } catch {
        return undefined;
      }
    },

    async remove(issue) {
      const dir = worktreePath(root, issue);
      if (!existsSync(dir)) return undefined;
      return removeWorktree(root, dir).reason;
    },
  };
  return worktrees;
}
