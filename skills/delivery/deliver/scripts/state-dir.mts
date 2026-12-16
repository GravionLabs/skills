// Where the run data of the loop lives: one state directory per user, `<owner>/<repo>/<run>/` below it. `retro` does
// not read it: it reads the events of a run.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { repoOfUrl } from './event-dir.mts';

/** `DELIVER_STATE_DIR`, else `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver` (Windows: `%LOCALAPPDATA%`). */
export function stateRoot(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): string {
  if (env.DELIVER_STATE_DIR) return path.resolve(env.DELIVER_STATE_DIR);
  const base =
    platform === 'win32' && env.LOCALAPPDATA
      ? env.LOCALAPPDATA
      : env.XDG_STATE_HOME && path.posix.isAbsolute(env.XDG_STATE_HOME)
        ? env.XDG_STATE_HOME
        : path.join(home, '.local', 'state');
  return path.join(base, 'gravionlabs', 'deliver');
}

function git(cwd: string, ...args: string[]): string | undefined {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** `owner/repo` of `origin` of the repository of `cwd`; a repository without one is `local/<folder name>`. */
export function repositorySlug(cwd: string): string {
  const url = git(cwd, 'remote', 'get-url', 'origin');
  const named = url && repoOfUrl(url);
  if (named && /^[^/]+\/[^/]+$/.test(named)) return named;
  const common = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const main = common && path.basename(common) === '.git' ? path.dirname(common) : common;
  return `local/${path.basename(main ?? path.resolve(cwd)).replace(/[^A-Za-z0-9._-]+/g, '-')}`;
}

/** The folder of the runs of one repository: `<state>/<owner>/<repo>`. */
export const repositoryRuns = (cwd: string, env: NodeJS.ProcessEnv = process.env): string =>
  path.join(stateRoot(env), ...repositorySlug(cwd).split('/'));
