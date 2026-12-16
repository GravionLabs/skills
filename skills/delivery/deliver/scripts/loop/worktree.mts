// The one worktree of an issue (`<root>/.worktrees/wt-<nr>`, #1770): the worker and the review of the issue use it in
// turn. Before each session it is put at the commit the session starts from. Unpushed commits and changed tracked
// files are never thrown away: the issue then needs a person, and the reason names the worktree. Only a merge removes
// it, through `removeWorktree`, which keeps a worktree with work that is not pushed.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { removeWorktree, worktreePath } from '../worktrees.mts';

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
  sameDiff(dir: string, base: string, approved: string, head: string): Promise<boolean>;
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
        if (error)
          reject(
            new Error(`git ${args[0]}: ${String(stderr).trim().split('\n')[0] || error.message}`),
          );
        else resolve(String(stdout).trim());
      },
    );
  });

/** Why the worktree holds work that a checkout would lose: changed tracked files, or commits on no remote. */
async function unsaved(dir: string, branch?: string): Promise<string | undefined> {
  if (await git(dir, 'status', '--porcelain', '--untracked-files=no'))
    return 'changed tracked files';
  const heads = ['HEAD'];
  if (branch && (await git(dir, 'branch', '--list', branch))) heads.push(`refs/heads/${branch}`);
  for (const head of heads) {
    const count = Number(await git(dir, 'rev-list', '--count', head, '--not', '--remotes'));
    if (count > 0) return `${count} unpushed commit${count === 1 ? '' : 's'} on ${head}`;
  }
  return undefined;
}

/** The worktrees of the issues of the checkout `root`. */
export function issueWorktrees(root: string): IssueWorktrees {
  return {
    async place(issue, branch, commit) {
      const dir = worktreePath(root, issue);
      try {
        const target = commit ?? `origin/${branch}`;
        await git(root, 'fetch', 'origin', branch);
        if (!existsSync(dir)) await git(root, 'worktree', 'add', '--detach', dir, target);
        const why = await unsaved(dir, commit && branch);
        if (why)
          return {
            needsYou: `the worktree ${dir} holds ${why}: save or remove that work`,
          };
        await git(dir, 'checkout', '--detach', target);
        if (commit) {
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

    async sameDiff(dir, base, approved, head) {
      const changes = async (commit: string) =>
        (await git(dir, 'diff', '--no-color', `origin/${base}...${commit}`))
          .split('\n')
          .filter((line) => !line.startsWith('index '))
          // the line numbers of a hunk move with the base; its function context stays
          .map((line) => line.replace(/^@@ [^@]* @@/, '@@'))
          .join('\n');
      try {
        await git(dir, 'fetch', 'origin', base);
        return (await changes(approved)) === (await changes(head));
      } catch {
        return false;
      }
    },

    async changes(dir, base, head) {
      try {
        await git(dir, 'fetch', 'origin', base);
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
}
