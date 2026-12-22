import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/delivery/skills-manage/scripts/Install-Skills.ps1',
);
const pwsh =
  process.platform === 'win32'
    ? ''
    : spawnSync('sh', ['-c', 'command -v pwsh'], { encoding: 'utf8' }).stdout.trim();

describe.skipIf(!pwsh)('Install-Skills.ps1 names /poimen-setup', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sipoimen-'));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // an own process with an own PATH: the developer's machine may have poimen
  it.each([
    ['delivery', true, true],
    ['delivery', false, false],
    ['ts', true, false],
  ])('group %s, poimen on PATH: %s -> named: %s', (group, installed, named) => {
    const home = fs.mkdtempSync(path.join(tmp, 'home-'));
    const bin = path.join(home, 'bin');
    const called = path.join(home, 'called');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    if (installed)
      fs.writeFileSync(path.join(bin, 'poimen'), `#!/bin/sh\n: > '${called}'\n`, { mode: 0o755 });
    const r = spawnSync(pwsh, ['-NoProfile', '-File', SCRIPT, '-Groups', group], {
      encoding: 'utf8',
      cwd: home,
      env: { ...process.env, HOME: home, XDG_STATE_HOME: '', PATH: `${bin}:/usr/bin:/bin` },
    });
    expect(r.status).toBe(0);
    const { notes } = JSON.parse(r.stdout) as { notes: string[] };
    expect(notes.some((n) => n.includes('/poimen-setup'))).toBe(named);
    expect(fs.existsSync(called)).toBe(false);
  });
});
