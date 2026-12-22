import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const skills = path.resolve(__dirname, '../../../skills');
const SCRIPT = path.join(skills, 'delivery/skills-manage/scripts/Install-Skills.ps1');
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

describe.skipIf(!hasPwsh)('Install-Skills.ps1 maps the detected stack to groups', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'simobile-')));
    // the installed detect-techstack of the user's home
    fs.cpSync(
      path.join(skills, 'shared/detect-techstack'),
      path.join(tmp, 'home/.claude/skills/detect-techstack'),
      { recursive: true },
    );
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it.each([
    {
      stack: 'a Tauri plugin',
      files: [
        'android/build.gradle.kts',
        'android/src/main/java/com/plugin/example/ExamplePlugin.kt',
        'ios/Package.swift',
      ],
      groups: ['kt', 'swift'],
      skills: ['kt-implementation', 'kt-test', 'swift-implementation', 'swift-test'],
    },
    {
      stack: 'Rust',
      files: ['Cargo.toml'],
      groups: ['rs'],
      skills: ['rs-implementation', 'rs-test'],
    },
    {
      stack: '.NET',
      files: ['App.csproj'],
      groups: ['dotnet'],
      skills: ['cs-implementation', 'cs-test', 'dotnet-aspire', 'dotnet-create-solution'],
    },
  ])('$stack: proposes $groups without -Groups', ({ stack, files, groups, skills: wanted }) => {
    const home = path.join(tmp, 'home');
    const project = path.join(tmp, stack.replace(/\W/g, ''));
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true });
      fs.writeFileSync(path.join(project, f), '');
    }
    const r = spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, '-DryRun'], {
      encoding: 'utf8',
      cwd: project,
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.groups).toEqual(expect.arrayContaining(groups));
    expect(out.wouldInstall).toEqual(expect.arrayContaining(wanted));
  });
});
