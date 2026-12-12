import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = path.resolve(
  __dirname,
  '../../../skills/delivery/skills-manage/scripts/Install-Skills.ps1',
);
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

describe.skipIf(!hasPwsh || process.platform === 'win32')(
  'Install-Skills.ps1 reports missing requirements',
  () => {
    let tmp: string;
    const install = (dir: string, name: string, requires?: string) => {
      const skill = path.join(tmp, dir, name);
      fs.mkdirSync(skill, { recursive: true });
      const meta = requires ? `metadata:\n  requires: ${requires}\n` : '';
      fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: ${name}\n${meta}---\n`);
    };

    beforeAll(() => {
      tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sireq-')));
      // a project with a language skill, without `implementation`
      install('project/.claude/skills', 'ts-implementation', 'implementation, detect-techstack');
      install('project/.agents/skills', 'detect-techstack');
      fs.mkdirSync(path.join(tmp, 'bin'));
      fs.writeFileSync(path.join(tmp, 'bin', 'npx'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    });
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const run = (args: string[]) => {
      const r = spawnSync('pwsh', ['-NoProfile', '-File', script, ...args], {
        encoding: 'utf8',
        cwd: path.join(tmp, 'project'),
        env: {
          ...process.env,
          HOME: path.join(tmp, 'home'),
          USERPROFILE: path.join(tmp, 'home'),
          PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`,
        },
      });
      expect(r.status, r.stderr).toBe(0);
      return JSON.parse(r.stdout).missingRequirements;
    };
    const lacking = [{ skill: 'ts-implementation', missing: ['implementation'] }];

    it('on install, per installed skill', () => {
      expect(run(['-Groups', 'ts'])).toEqual(lacking);
    });

    it('not for a requirement this run installs', () => {
      expect(run(['-DryRun', '-Groups', 'shared'])).toEqual([]);
    });

    it('not for a requirement installed globally, in a project install', () => {
      install('home/.config/opencode/skills', 'implementation');
      try {
        expect(run(['-Groups', 'ts'])).toEqual([]);
        expect(run(['-Update', '-Groups', 'ts'])).toEqual([]);
      } finally {
        fs.rmSync(path.join(tmp, 'home'), { recursive: true });
      }
    });

    it('for a global install, not satisfied by a project skill', () => {
      install('home/.claude/skills', 'ts-test', 'detect-techstack');
      try {
        expect(run(['-DryRun', '-Global', '-Groups', 'ts'])).toEqual([
          { skill: 'ts-test', missing: ['detect-techstack'] },
        ]);
      } finally {
        fs.rmSync(path.join(tmp, 'home'), { recursive: true });
      }
    });

    it('on update', () => {
      expect(run(['-Update', '-Groups', 'ts'])).toEqual(lacking);
    });
  },
);
