import { spawnSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/delivery/skills-manage/scripts/Install-Skills.ps1',
);
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

describe.skipIf(!hasPwsh)('Install-Skills.ps1 notes a .gitignore that hides .agents/', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sigitignore-')));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const notes = (name: string, gitignore: string): string[] => {
    const project = path.join(tmp, name);
    const home = path.join(tmp, 'home');
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, '.gitignore'), gitignore);
    const r = spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, '-DryRun', '-Groups', 'go'], {
      encoding: 'utf8',
      cwd: project,
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    expect(r.status).toBe(0);
    return (JSON.parse(r.stdout) as { notes: string[] }).notes;
  };

  it('names the three exceptions when a line ignores .agents/', () => {
    const exceptions = ['!.agents/skills/', '!.agents/config.json', '!.agents/lessons/'];
    const note = notes('hidden', 'node_modules\n.agents/*\n').filter((n) =>
      exceptions.every((e) => n.includes(e)),
    );
    expect(note).toHaveLength(1);
  });

  it('says nothing when no line ignores .agents/', () => {
    expect(notes('visible', 'node_modules\n')).toEqual([]);
  });
});
