import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;
const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/delivery/skills-manage/scripts/Install-Skills.ps1',
);

describe.skipIf(!hasPwsh)('Install-Skills.ps1 notes vaults', () => {
  let tmp: string;
  let home: string;

  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sivault-')));
    home = path.join(tmp, 'home');
    for (const m of ['detect-techstack', 'github-issue', 'deliver']) {
      fs.mkdirSync(path.join(home, '.claude', 'skills', m), { recursive: true });
      fs.writeFileSync(path.join(home, '.claude', 'skills', m, 'SKILL.md'), '');
    }
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const project = (name: string, files: string[]) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of files) {
      if (f.endsWith('/')) fs.mkdirSync(path.join(dir, f), { recursive: true });
      else fs.writeFileSync(path.join(dir, f), '');
    }
    return dir;
  };
  const dry = (cwd: string, args: string[] = [], userHome = home) => {
    const r = spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, '-DryRun', ...args], {
      encoding: 'utf8',
      cwd,
      env: { ...process.env, HOME: userHome, XDG_STATE_HOME: '' },
    });
    expect(r.status).toBe(0);
    return JSON.parse(r.stdout) as {
      groups: string[];
      wouldInstall: string[];
      commands: string[];
      notes: string[];
    };
  };
  const nixeCall =
    'npx -y skills add GravionLabs/nixe --skill vault-setup -a claude-code -a opencode -a github-copilot -y';

  it('installs vault-setup from nixe for a .obsidian folder without build file', () => {
    const r = dry(project('obs', ['.obsidian/']));
    expect(r.groups).toEqual(['vault']);
    expect(r.wouldInstall).toEqual(['vault-setup']);
    expect(r.commands).toEqual([expect.stringContaining(nixeCall)]);
    expect(r.notes.join(' ')).toContain('/vault-setup para');
  });

  it('proposes school for Profile.md', () => {
    const r = dry(project('nixe', ['.nixe/', 'Profile.md']));
    expect(r.groups).toEqual(['vault', 'school']);
    expect(r.commands).toEqual([expect.stringContaining(nixeCall)]);
    expect(r.notes.join(' ')).toContain('/vault-setup school');
  });

  it.each(['school', 'teacher'])('proposes %s for its profile in .nixe/config.json', (profile) => {
    const dir = project(`cfg-${profile}`, ['.nixe/']);
    const config = { files: { [`${profile}-profile`]: 'X.md' } };
    fs.writeFileSync(path.join(dir, '.nixe', 'config.json'), JSON.stringify(config));
    const r = dry(dir);
    expect(r.groups).toEqual(['vault', profile]);
    expect(r.notes.join(' ')).toContain(`/vault-setup ${profile}`);
  });

  it.each(['Teacher.md', 'Lehrkraft.md'])('proposes teacher for %s', (file) => {
    const r = dry(project(`t-${file}`, ['.obsidian/', file]));
    expect(r.groups).toEqual(['vault', 'teacher']);
    expect(r.commands).toEqual([expect.stringContaining(nixeCall)]);
  });

  it('proposes nothing for a vault-like folder with a build file', () => {
    expect(dry(project('built', ['.obsidian/', 'package.json'])).groups).toEqual([]);
    expect(dry(project('built2', ['.nixe/', 'App.csproj'])).groups).toEqual([]);
  });

  it('proposes no vault group without a vault folder', () => {
    expect(dry(project('plain', ['Profile.md'])).groups).toEqual([]);
  });

  it('has shared in core and all, and keeps vault and school out of them', () => {
    for (const preset of ['core', 'all']) {
      const r = dry(project(`p-${preset}`, []), ['-Groups', preset]);
      expect(r.groups).toContain('shared');
      expect(r.groups).not.toContain('vault');
      expect(r.groups).not.toContain('school');
      expect(r.wouldInstall.some((s) => /^(vault|school)-/.test(s))).toBe(false);
    }
  });

  it('keeps vault skills out of the GravionLabs/skills call and unpinned', () => {
    const r = dry(project('named', []), ['-Groups', 'vault,school,teacher,go', '-Ref', 'v1']);
    expect(r.groups).toEqual(['vault', 'school', 'teacher', 'go']);
    expect(r.commands).toHaveLength(2);
    expect(r.commands[0]).toContain('GravionLabs/skills#v1 --skill go-implementation');
    expect(r.commands[0]).not.toMatch(/(vault|school|teach)-/);
    expect(r.commands[1]).toContain(nixeCall);
  });

  const installed = (name: string, source?: string) => {
    const dir = project(name, ['.obsidian/', '.claude/skills/vault-setup/']);
    fs.writeFileSync(path.join(dir, '.claude/skills/vault-setup/SKILL.md'), '');
    if (source) {
      const lock = { version: 1, skills: { 'vault-setup': { source } } };
      fs.writeFileSync(path.join(dir, 'skills-lock.json'), JSON.stringify(lock));
    }
    return dir;
  };

  it('skips an installed vault-setup of nixe', () => {
    const r = dry(installed('has-nixe', 'GravionLabs/nixe'));
    expect(r.commands).toEqual([]);
    expect(r.notes.join(' ')).toContain('/vault-setup para');
  });

  it.each([
    ['old', 'GravionLabs/skills'],
    ['unlocked', undefined],
  ])('installs vault-setup from nixe over an %s one', (name, source) => {
    const r = dry(installed(`has-${name}`, source));
    expect(r.wouldInstall).toEqual(['vault-setup']);
    expect(r.commands).toEqual([expect.stringContaining(nixeCall)]);
    expect(r.notes.join(' ')).toContain('/vault-setup update');
  });

  it('reads the global lock file for -Global', () => {
    const userHome = path.join(tmp, 'global-home');
    const skill = path.join(userHome, '.claude', 'skills', 'vault-setup');
    fs.mkdirSync(skill, { recursive: true });
    fs.writeFileSync(path.join(skill, 'SKILL.md'), '');
    fs.mkdirSync(path.join(userHome, '.agents'));
    const lock = { version: 3, skills: { 'vault-setup': { source: 'GravionLabs/nixe' } } };
    fs.writeFileSync(path.join(userHome, '.agents', '.skill-lock.json'), JSON.stringify(lock));
    const r = dry(project('global', []), ['-Global', '-Groups', 'vault'], userHome);
    expect(r.commands).toEqual([]);
  });
});
