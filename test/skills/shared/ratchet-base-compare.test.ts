import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const RUNNER = path.join(root, 'skills/shared/ratchet/scripts/run-ratchets.mts');
const BASELINE = path.join(root, 'skills/shared/ratchet/scripts/baseline.mts');

describe('ratchet runner compares baselines with the base branch', () => {
  let repo: string;
  const git = (...a: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
      cwd: repo,
      encoding: 'utf8',
    });
  const write = (f: string, c: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), c);
  };
  // The ratchet script prints the current violations from `violations.txt` into baseline.mts.
  const script = (name: string, kind: string, baseline: string) => `
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const r = spawnSync(process.execPath, ['${BASELINE}', '--baseline', '${baseline}', '--kind', '${kind}', ...process.argv.slice(2)],
  { input: readFileSync('${name}.txt', 'utf8'), encoding: 'utf8', env: process.env });
process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status ?? 1);`;
  const run = (env: Record<string, string> = {}, ...args: string[]) => {
    const e = {
      ...process.env,
      GITHUB_BASE_REF: '',
      GITHUB_HEAD_REF: '',
      DELIVER_BASE: '',
      ...env,
    };
    const r = spawnSync(process.execPath, [RUNNER, '--dir', 'scripts/ratchets', ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: e,
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const commit = (m: string) => {
    git('add', '.');
    git('commit', '-q', '-m', m);
  };

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ratchet-base-'));
    git('init', '-q', '-b', 'main');
    write('scripts/ratchets/check-e-ratchet.mts', script('e', 'entry', 'e.baseline'));
    write('scripts/ratchets/check-c-ratchet.mts', script('c', 'count', 'c.baseline.json'));
    write('e.txt', 'a.ts:r\nb.ts:r\n');
    write('e.baseline', 'a.ts:r\nb.ts:r\n');
    write('c.txt', 'a.ts\t2\nb.ts\t1\n');
    write('c.baseline.json', '{\n  "a.ts": 2,\n  "b.ts": 1\n}\n');
    commit('base');
    git('update-ref', 'refs/remotes/origin/release/next', 'HEAD');
    git('checkout', '-q', '-b', 'work');
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it('passes an unchanged baseline', () => {
    expect(run().status).toBe(0);
  });

  it('fails a new entry and a higher count and names them', () => {
    write('e.txt', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    write('e.baseline', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    write('c.txt', 'a.ts\t3\nb.ts\t1\n');
    write('c.baseline.json', '{\n  "a.ts": 3,\n  "b.ts": 1\n}\n');
    commit('grow');
    const r = run();
    expect(r.status).toBe(1);
    expect(r.out.includes('+ c.ts:r')).toBe(true);
    expect(r.out.includes('+ a.ts (2 -> 3)')).toBe(true);
    expect(r.out.includes('Baseline grew against origin/release/next')).toBe(true);
  });

  it('passes a baseline file that does not exist at the base', () => {
    write('scripts/ratchets/check-n-ratchet.mts', script('n', 'entry', 'n.baseline'));
    write('n.txt', 'x:r\n');
    write('n.baseline', 'x:r\n');
    commit('new ratchet');
    expect(run().status).toBe(0);
  });

  it('passes a renamed path with the same entry and count', () => {
    write('src/old.ts', 'content that stays the same for rename detection\n'.repeat(5));
    write('e.txt', 'src/old.ts:r\n');
    write('e.baseline', 'src/old.ts:r\n');
    write('c.txt', 'src/old.ts\t2\n');
    write('c.baseline.json', '{"src/old.ts": 2}\n');
    commit('base2');
    git('update-ref', 'refs/remotes/origin/release/next', 'HEAD');
    git('mv', 'src/old.ts', 'src/new.ts');
    write('e.txt', 'src/new.ts:r\n');
    write('e.baseline', 'src/new.ts:r\n');
    write('c.txt', 'src/new.ts\t2\n');
    write('c.baseline.json', '{"src/new.ts": 2}\n');
    commit('move');
    expect(run().status).toBe(0);
  });

  it('fails when the base is missing and names the fetch', () => {
    git('update-ref', '-d', 'refs/remotes/origin/release/next');
    const r = run();
    expect(r.status).toBe(1);
    expect(/fetch/.test(r.out)).toBe(true);
    const e = run({ GITHUB_BASE_REF: 'nope' });
    expect(e.status).toBe(1);
    expect(e.out.includes('origin/nope')).toBe(true);
  });

  it('does not compare for --init, --prune or a release pull request', () => {
    write('e.txt', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    write('e.baseline', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    commit('grow');
    expect(run().status).toBe(1);
    expect(run({ GITHUB_HEAD_REF: 'release/next' }).status).toBe(0);
    for (const f of ['e.baseline', 'c.baseline.json'])
      fs.rmSync(path.join(repo, f), { force: true });
    expect(run({}, '--init').status).toBe(0);
  });

  it('takes the base from --base', () => {
    write('e.txt', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    write('e.baseline', 'a.ts:r\nb.ts:r\nc.ts:r\n');
    commit('grow');
    git('update-ref', 'refs/remotes/origin/other', 'HEAD');
    expect(run({}, '--base', 'origin/other').status).toBe(0);
  });
});
