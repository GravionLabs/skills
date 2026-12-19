import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const skills = path.resolve(__dirname, '../../../skills');
const SCRIPT = path.join(skills, 'delivery/skills-manage/scripts/Install-Skills.ps1');
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

describe.skipIf(!hasPwsh)('Install-Skills.ps1 on a Tauri plugin', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'simobile-')));
    // the installed detect-techstack of the user's home
    fs.cpSync(
      path.join(skills, 'shared/detect-techstack'),
      path.join(tmp, 'home/.claude/skills/detect-techstack'),
      { recursive: true },
    );
    for (const f of [
      'android/build.gradle.kts',
      'android/src/main/java/com/plugin/example/ExamplePlugin.kt',
      'ios/Package.swift',
    ]) {
      fs.mkdirSync(path.dirname(path.join(tmp, 'project', f)), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'project', f), '');
    }
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('proposes the kotlin and swift groups without -Groups', () => {
    const home = path.join(tmp, 'home');
    const r = spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, '-DryRun'], {
      encoding: 'utf8',
      cwd: path.join(tmp, 'project'),
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.groups).toEqual(expect.arrayContaining(['kotlin', 'swift']));
    expect(out.wouldInstall).toEqual(
      expect.arrayContaining([
        'kotlin-implementation',
        'kotlin-test',
        'swift-implementation',
        'swift-test',
      ]),
    );
  });
});
