import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repositorySlug, stateRoot } from '../../../skills/delivery/deliver/scripts/state-dir.mts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'state-dir-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout.trim();
function repository(name: string, url?: string): string {
  const repo = path.join(dir, name);
  mkdirSync(repo);
  git(repo, 'init', '-q');
  if (url) git(repo, 'remote', 'add', 'origin', url);
  return repo;
}

describe('state directory of the loop', () => {
  it('resolves DELIVER_STATE_DIR, then XDG_STATE_HOME, then ~/.local/state', () => {
    expect(stateRoot({ DELIVER_STATE_DIR: '/x/y' }, 'linux', '/h')).toBe(path.resolve('/x/y'));
    expect(stateRoot({ XDG_STATE_HOME: '/s' }, 'linux', '/h')).toBe(
      path.join('/s', 'gravionlabs', 'deliver'),
    );
    expect(stateRoot({ XDG_STATE_HOME: 'rel' }, 'linux', '/h')).toBe(
      path.join('/h', '.local', 'state', 'gravionlabs', 'deliver'),
    );
  });

  it('names a repository by owner/repo of origin, else local/<folder>', () => {
    expect(repositorySlug(repository('a', 'https://github.com/acme/widgets.git'))).toBe(
      'acme/widgets',
    );
    expect(repositorySlug(repository('b'))).toBe('local/b');
  });
});
