import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFakeGh } from '../../helpers/fake-gh';
import { expectSkillHelp } from '../../helpers/skill-help';

const skill = path.resolve(__dirname, '../../../skills/github/github-quota');
const SETUP = path.join(skill, 'scripts/setup.mts');

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
    .sort();

// setup, status and remove in a temporary home with a fake gh; POSIX only (the wrapper is sh).
describe.skipIf(process.platform === 'win32')('github-quota setup.mts', () => {
  let tmp: string;
  let home: string;
  let bin: string;
  let fake: ReturnType<typeof createFakeGh>;
  const nodeDir = path.dirname(process.execPath);

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-quota-setup-'));
    fake = createFakeGh(path.join(tmp, 'fake'), `() => ({ rest: 'gh version 9.9.9' })`);
  });
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(tmp, 'home-'));
    bin = path.join(home, '.local/bin');
    for (const f of ['.zshrc', '.bashrc', '.profile'])
      fs.writeFileSync(path.join(home, f), `# ${f}\n`);
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // PATH: the given directories, then node and the system tools of the wrapper (a CI runner has a real gh there,
  // behind the fake one). `null` as the first directory: the given ones only.
  const setup = (pathDirs: (string | null)[], ...args: string[]) => {
    const dirs =
      pathDirs[0] === null ? pathDirs.slice(1) : [...pathDirs, nodeDir, '/usr/bin', '/bin'];
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, PATH: dirs.join(':') };
    for (const k of ['XDG_STATE_HOME', 'GH_QUOTA_PID', 'GH_QUOTA_SKIP']) delete env[k];
    const r = spawnSync(process.execPath, [SETUP, ...args], { encoding: 'utf8', env });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };

  it('installs the wrapper first on PATH, checks it and creates nothing else', () => {
    const logs = path.join(home, '.local/state/gh-calls');
    fs.mkdirSync(logs, { recursive: true });
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
    fs.writeFileSync(path.join(logs, `${old}.tsv`), '');

    const r = setup([bin, fake.bin], 'setup');
    expect(r.err).toBe('');
    expect(r.status).toBe(0);
    expect(r.out).toContain('gh version 9.9.9');
    expect(r.out).not.toContain('export PATH');
    expect(fs.statSync(path.join(bin, 'gh')).mode & 0o111).not.toBe(0);
    // No scheduled task, service or profile change: the wrapper, today's log of the check and the untouched profiles.
    const today = new Date().toISOString().slice(0, 10);
    expect(files(home)).toEqual(
      [
        '.bashrc',
        '.local/bin/gh',
        `.local/state/gh-calls/${today}.tsv`,
        '.profile',
        '.zshrc',
      ].sort(),
    );
    expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8')).toBe('# .zshrc\n');

    const status = setup([bin, fake.bin], 'status');
    expect(status.out.split('\n').slice(0, 3)).toEqual([
      `wrapper: ${bin}/gh installed`,
      `first on PATH: yes (gh runs ${bin}/gh)`,
      `real gh: ${fake.bin}/gh`,
    ]);
  });

  it('names the PATH line to add when its directory is not before the real gh and edits no profile', () => {
    const r = setup([fake.bin, bin], 'setup');
    expect(r.status).toBe(0);
    expect(r.out.split('\n')).toContain(`export PATH="${bin}:$PATH"`);
    for (const f of ['.zshrc', '.bashrc', '.profile'])
      expect(fs.readFileSync(path.join(home, f), 'utf8')).toBe(`# ${f}\n`);
    expect(setup([fake.bin, bin], 'status').out.split('\n')[1]).toBe(
      `first on PATH: no (gh runs ${fake.bin}/gh)`,
    );
  });

  it('removes the wrapper and leaves the log', () => {
    setup([bin, fake.bin], 'setup');
    const r = setup([bin, fake.bin], 'remove');
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(bin, 'gh'))).toBe(false);
    expect(fs.existsSync(path.join(home, '.local/state/gh-calls'))).toBe(true);
    expect(setup([bin, fake.bin], 'status').out.split('\n')[0]).toBe(
      `wrapper: ${bin}/gh not installed`,
    );
  });

  it('replaces the hand-made predecessor', () => {
    fs.mkdirSync(bin, { recursive: true });
    const hand =
      '#!/bin/sh\n# gh wrapper: writes one line per call to ~/.local/state/gh-calls/<day>.tsv, then runs the real gh.\n';
    fs.writeFileSync(path.join(bin, 'gh'), hand, { mode: 0o755 });
    expect(setup([bin, fake.bin], 'setup').status).toBe(0);
    expect(fs.readFileSync(path.join(bin, 'gh'), 'utf8')).toBe(
      fs
        .readFileSync(path.join(skill, 'bin/gh'), 'utf8')
        .replace(
          /^cache_script=$/m,
          `cache_script='${path.join(skill, 'scripts/etag-cache.mts')}'`,
        ),
    );
  });

  it.each(['setup', 'remove'])('%s refuses a gh that is not the wrapper', (mode) => {
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho mine\n', { mode: 0o755 });
    const r = setup([bin, fake.bin], mode);
    expect(r.status).toBe(1);
    expect(r.err).toMatch(/not the github-quota wrapper/);
    expect(fs.readFileSync(path.join(bin, 'gh'), 'utf8')).toBe('#!/bin/sh\necho mine\n');
  });

  it('refuses setup without a gh on PATH', () => {
    const r = setup([null, bin], 'setup');
    expect(r.status).toBe(1);
    expect(fs.existsSync(path.join(bin, 'gh'))).toBe(false);
  });

  it('installs into --dir', () => {
    const dir = path.join(home, 'tools');
    expect(setup([dir, fake.bin], 'setup', '--dir', dir).status).toBe(0);
    expect(fs.existsSync(path.join(dir, 'gh'))).toBe(true);
  });

  it('rejects an unknown mode with exit 2', () => {
    expect(setup([fake.bin], 'install').status).toBe(2);
  });

  it('follows the help convention', () => {
    expectSkillHelp(skill);
  });
});
