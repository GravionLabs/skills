// Who may write to a repository (#1570). The author association does not state the permission: a member or a
// collaborator can have only read or triage access, so GitHub is asked for the permission of the login.

/** The associations worth a permission read; anyone else is refused without one. */
export const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/** `true` with `write` or `admin` on `repo`, `false` with less, `undefined` when it could not be read. */
export type WriteAccess = (repo: string, login: string) => boolean | undefined;

/**
 * Reads `repos/<repo>/collaborators/<login>/permission` through `read` (the route to the answer of `gh api`), once
 * per repository and login of `cache`. A failed read is not cached. `maintain` is reported as `write`, `triage` as
 * `read`.
 */
export function writeAccess(
  read: (route: string) => string,
  cache = new Map<string, boolean>(),
): WriteAccess {
  return (repo, login) => {
    const key = `${repo}#${login}`.toLowerCase();
    const known = cache.get(key);
    if (known !== undefined) return known;
    try {
      const route = `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`;
      const { permission } = JSON.parse(read(route)) as { permission?: unknown };
      if (typeof permission !== 'string') return undefined;
      const may = permission === 'write' || permission === 'admin';
      cache.set(key, may);
      return may;
    } catch {
      return undefined;
    }
  };
}
