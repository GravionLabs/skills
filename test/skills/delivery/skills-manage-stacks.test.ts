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

// #1969: the old group names and the installed skills with an old name
describe.skipIf(!hasPwsh || process.platform === 'win32')('Install-Skills.ps1 old names', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sirename-')));
    fs.mkdirSync(path.join(tmp, 'home'));
    fs.mkdirSync(path.join(tmp, 'bin'));
    fs.writeFileSync(path.join(tmp, 'bin/npx'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const run = (project: string, args: string[]) => {
    const home = path.join(tmp, 'home');
    fs.mkdirSync(project, { recursive: true });
    return spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, ...args], {
      encoding: 'utf8',
      cwd: project,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`,
      },
    });
  };

  it.each([
    ['rust', 'rs'],
    ['kotlin', 'kt'],
  ])('-Groups %s names %s and installs nothing', (old, id) => {
    const r = run(path.join(tmp, old), ['-Groups', old]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`'${old}' is now '${id}'`);
    expect(r.stdout).toBe('');
  });

  it.each([
    ['a dry run', ['-DryRun', '-Groups', 'rs']],
    ['a dry update', ['-Update', '-DryRun']],
  ])('lists an installed old skill with both commands in %s', (mode, args) => {
    const project = path.join(tmp, mode.replace(/\W/g, ''));
    const installed = path.join(project, '.agents/skills/rust-test');
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, 'SKILL.md'), '---\n---\n');
    const r = run(project, args);
    expect(r.status, r.stderr).toBe(0);
    const notes = (JSON.parse(r.stdout).notes as string[]).join('\n');
    expect(notes).toContain('npx skills remove rust-test');
    expect(notes).toContain('npx skills add GravionLabs/skills --skill rs-test');
    expect(fs.existsSync(path.join(installed, 'SKILL.md'))).toBe(true);
  });

  it('says nothing about old skills when none is installed', () => {
    const r = run(path.join(tmp, 'clean'), ['-DryRun', '-Groups', 'rs']);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).notes.join('\n')).not.toContain('skills remove');
  });
});
