// Where the run folders of the deliver loop are, for the scripts of `retro`.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

/** The state directory of the loop (the rules of deliver/scripts/state-dir.mts): `DELIVER_STATE_DIR`, else XDG. */
function stateRoot(): string {
  const env = process.env;
  if (env.DELIVER_STATE_DIR) return path.resolve(env.DELIVER_STATE_DIR);
  const xdg = env.XDG_STATE_HOME;
  const base =
    process.platform === 'win32' && env.LOCALAPPDATA
      ? env.LOCALAPPDATA
      : xdg && path.posix.isAbsolute(xdg)
        ? xdg
        : path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'gravionlabs', 'deliver');
}

function gitOut(...args: string[]): string | undefined {
  try {
    return (
      execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() ||
      undefined
    );
  } catch {
    return undefined;
  }
}

/** `owner/repo` of `origin`, else `local/<folder name>`: the folder of the repository below the state directory. */
function slug(common: string): string {
  const url = gitOut('remote', 'get-url', 'origin');
  const scheme = url && /^[a-z][a-z0-9+.-]*:\/\/[^/]+\/(.*)$/i.exec(url);
  const named = (
    scheme ? scheme[1] : url && /^(?:[^/\\:]+@)?[^/\\:@]{2,}:(?!\/\/)(.*)$/.exec(url)?.[1]
  )
    ?.replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/, '');
  if (named && /^[^/]+\/[^/]+$/.test(named)) return named;
  const main = path.basename(common) === '.git' ? path.dirname(common) : common;
  return `local/${path.basename(main).replace(/[^A-Za-z0-9._-]+/g, '-')}`;
}

/**
 * The folders of the run folders: the state directory of this repository, then `<git-common-dir>/deliver` (runs before
 * it). `undefined` outside a git repository.
 */
export function defaultRoots(): string[] | undefined {
  const common = gitOut('rev-parse', '--path-format=absolute', '--git-common-dir');
  if (!common) return undefined;
  return [path.join(stateRoot(), ...slug(common).split('/')), path.join(common, 'deliver')];
}
