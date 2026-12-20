import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const skill = path.resolve(__dirname, '../../../skills/github/github-quota');
const FIXTURE = path.join(__dirname, 'fixtures/gh-calls-2026-12-19.tsv');
const which = (tool: string) =>
  spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
const posix = process.platform !== 'win32';
const pwsh = posix ? which('pwsh') : '';
const pinax = posix ? which('pinax') : '';

// the block the skill tells the agent to run, with its first two lines set
const block = /```powershell\n([\s\S]*?)```/.exec(
  fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8'),
)![1];

let root: string;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-quota-pinax-'));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const stub = (file: string, body: string) =>
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });

/** A home with a state directory and a `bin` on PATH, holding a fake gh. */
function sandbox() {
  const home = fs.mkdtempSync(path.join(root, 'home-'));
  const bin = path.join(home, 'bin');
  const state = path.join(home, '.local/state');
  fs.mkdirSync(path.join(state, 'gh-cache'), { recursive: true });
  fs.mkdirSync(path.join(state, 'gh-calls'));
  fs.mkdirSync(bin);
  stub(path.join(bin, 'gh'), 'echo "gh version 9.9.9"');
  return { home, bin, state };
}

function run(box: ReturnType<typeof sandbox>, mode: string, options: string[] = []) {
  const script = path.join(box.home, 'mode.ps1');
  const list = options.map((o) => `'${o.replaceAll("'", "''")}'`).join(', ');
  fs.writeFileSync(
    script,
    block
      .replace(/^\$mode = .*$/m, () => `$mode = '${mode}'`)
      .replace(/^\$options = .*$/m, () => `$options = @(${list})`),
  );
  return spawnSync(pwsh, ['-NoProfile', '-File', script], {
    encoding: 'utf8',
    env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, TMPDIR: os.tmpdir() },
  });
}

describe.skipIf(!pwsh)('github-quota SKILL.md with a fake pinax', () => {
  const fake = (box: ReturnType<typeof sandbox>, exit: number) =>
    stub(path.join(box.bin, 'pinax'), `echo "pinax $*"\nexit ${exit}`);

  it.each([
    ['setup', ['--dir', "/opt/my bin's"], "pinax setup-wrapper --dir /opt/my bin's"],
    ['remove', ['--dir', '/opt/bin'], 'pinax remove-wrapper --dir /opt/bin'],
    ['status', [], 'pinax wrapper-status'],
    ['report', ['--day', '2026-12-19'], 'pinax report --day 2026-12-19'],
  ])('%s passes its options through and returns the exit code', (mode, options, call) => {
    const box = sandbox();
    fake(box, 3);
    const r = run(box, mode, options);
    expect(r.stdout).toBe(`${call}\n`);
    expect(r.status).toBe(3);
  });

  it.each(['setup', 'remove', 'status', 'report'])(
    '%s without pinax prints how to install it, exits 1 and changes nothing',
    (mode) => {
      const box = sandbox();
      const old = path.join(box.state, 'gh-cache/a.json');
      fs.writeFileSync(old, '{}');
      const r = run(box, mode);
      expect(r.stdout).toBe(
        [
          'pinax is not on PATH. Install it, then run this again:',
          '  a release archive of https://github.com/GravionLabs/pinax/releases/latest (put pinax on PATH), or',
          '  cargo install --git https://github.com/GravionLabs/pinax --locked pinax-cli',
          '',
        ].join('\n'),
      );
      expect(r.status).toBe(1);
      expect(fs.existsSync(old)).toBe(true);
    },
  );

  it.each([
    ['setup', 0, ['b.cache']],
    ['setup', 1, ['a.json', 'b.cache']],
    ['status', 0, ['a.json', 'b.cache']],
  ])('%s ending with %i leaves the cache entries %j', (mode, exit, left) => {
    const box = sandbox();
    fake(box, exit);
    for (const name of ['a.json', 'b.cache'])
      fs.writeFileSync(path.join(box.state, 'gh-cache', name), '{}');
    fs.writeFileSync(path.join(box.state, 'gh-calls/2026-12-19.tsv'), '');
    run(box, mode);
    expect(fs.readdirSync(path.join(box.state, 'gh-cache')).sort()).toEqual(left);
    expect(fs.readdirSync(path.join(box.state, 'gh-calls'))).toEqual(['2026-12-19.tsv']);
  });
});

// CI has no pinax: these run where it is installed
describe.skipIf(!pwsh || !pinax)('github-quota with the installed pinax', () => {
  const withPinax = () => {
    const box = sandbox();
    fs.symlinkSync(pinax, path.join(box.bin, 'pinax'));
    return box;
  };

  it('setup replaces the former wrapper of the skill', () => {
    const box = withPinax();
    const dir = path.join(box.home, 'wrapper');
    fs.mkdirSync(dir);
    stub(
      path.join(dir, 'gh'),
      '# github-quota gh wrapper: logs one line per call, then runs the next gh on PATH unchanged\nexit 9',
    );
    fs.writeFileSync(path.join(box.state, 'gh-cache/a.json'), '{}');
    const r = run(box, 'setup', ['--dir', dir]);
    expect(r.status).toBe(0);
    expect(fs.readdirSync(path.join(box.state, 'gh-cache'))).toEqual([]);
    const status = run(box, 'status', ['--dir', dir]);
    expect(status.stdout.split('\n')[0]).toBe(`wrapper: ${dir}/gh installed`);
  });

  // The expected numbers are those the report of the former wrapper gave on this log.
  it('reports the same counts per hour as the former report', () => {
    const box = withPinax();
    fs.copyFileSync(FIXTURE, path.join(box.state, 'gh-calls/2026-12-19.tsv'));
    const r = spawnSync(pinax, ['report', '--day', '2026-12-19', '--json'], {
      encoding: 'utf8',
      env: { HOME: box.home, XDG_STATE_HOME: box.state, TMPDIR: os.tmpdir() },
    });
    const counts = (rest: number, graphql: number, other: number, cache: number[]) => ({
      total: rest + graphql + other,
      rest,
      graphql,
      other,
      cache: { hit: cache[0], miss: cache[1], pass: cache[2] },
    });
    const report = JSON.parse(r.stdout);
    expect(report.calls).toEqual(counts(7, 5, 2, [3, 1, 5]));
    expect(report.hours.map((h: { hour: number; calls: unknown }) => [h.hour, h.calls])).toEqual([
      [7, counts(3, 4, 0, [1, 1, 3])],
      [8, counts(4, 1, 0, [2, 0, 1])],
      [9, counts(0, 0, 2, [0, 0, 1])],
    ]);
  });
});
