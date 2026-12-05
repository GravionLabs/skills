import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendRunIndex,
  repositorySlug,
  stateRoot,
} from '../../../skills/delivery/deliver/scripts/state-dir.mts';

const scripts = path.resolve(__dirname, '../../../skills/delivery');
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
const row = (n: number, issue: number) =>
  JSON.stringify({ issue, outcome: 'merged', minutes: n, sessions: [] }) + '\n';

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

  it('collects two runs of two repositories in one runs.jsonl', () => {
    const env = { DELIVER_STATE_DIR: dir + '/state' };
    const counts = { merged: 1, aside: 0, waiting: 0, handedOver: 0 };
    appendRunIndex({ repository: 'acme/a', run: 'r1', start: 's', counts }, env);
    appendRunIndex({ repository: 'acme/b', run: 'r2', start: 's', counts }, env);
    const lines = readFileSync(path.join(dir, 'state', 'runs.jsonl'), 'utf8')
      .trim()
      .split('\n');
    expect(lines.map((l) => JSON.parse(l).repository)).toEqual(['acme/a', 'acme/b']);
  });

  it('retro finds a run of the new place and one of the old place', () => {
    const repo = repository('c', 'https://github.com/acme/c.git');
    const state = path.join(dir, 'state');
    const fresh = path.join(state, 'acme', 'c', '20261203T100000-2');
    const old = path.join(repo, '.git', 'deliver', '20261101T100000-1');
    for (const [folder, issue] of [
      [fresh, 2],
      [old, 1],
    ] as const) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, 'results.jsonl'), row(5, issue));
    }
    const out = spawnSync(
      process.execPath,
      [path.join(scripts, 'retro/scripts/run-metrics.mts'), '--issues', '1,2'],
      { cwd: repo, encoding: 'utf8', env: { ...process.env, DELIVER_STATE_DIR: state } },
    );
    expect(out.status, out.stderr).toBe(0);
    const data = JSON.parse(out.stdout);
    expect(data.issues.map((i: { issue: number }) => i.issue)).toEqual([1, 2]);
    expect(data.runs.map((r: { run: string }) => r.run)).toEqual([
      '20261101T100000-1',
      '20261203T100000-2',
    ]);
  });

  it('migrates the old runs and indexes them', () => {
    const repo = repository('d', 'https://github.com/acme/d.git');
    const old = path.join(repo, '.git', 'deliver', '20261101T100000-1');
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, 'results.jsonl'), row(5, 1));
    const state = path.join(dir, 'state');
    const out = spawnSync(
      process.execPath,
      [path.join(scripts, 'deliver/scripts/migrate-run-data.mts')],
      { cwd: repo, encoding: 'utf8', env: { ...process.env, DELIVER_STATE_DIR: state } },
    );
    expect(out.status, out.stderr).toBe(0);
    expect(
      readFileSync(path.join(state, 'acme', 'd', '20261101T100000-1', 'results.jsonl'), 'utf8'),
    ).toBe(row(5, 1));
    const index = JSON.parse(readFileSync(path.join(state, 'runs.jsonl'), 'utf8'));
    expect(index).toMatchObject({
      repository: 'acme/d',
      run: '20261101T100000-1',
      counts: { merged: 1 },
    });
  });
});
