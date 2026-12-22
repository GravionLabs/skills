import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PwshWorker } from '../helpers/pwsh-worker';

// The tests name the LaunchAgent folder of -Limits -Persist, in a fake HOME only.
// persistence-allowed: docs/adr/0031-an-opt-in-macos-launchagent-for-check-prerequisites-limits.md

const SCRIPT = path.resolve(
  __dirname,
  '../../skills/shared/check-prerequisites/scripts/Check-Prerequisites.ps1',
);
const hasPwsh = spawnSync('sh', ['-c', 'command -v pwsh']).status === 0;

const LABEL = 'com.gravionlabs.check-prerequisites.limits';
const plistText = (value: number) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.gravionlabs.check-prerequisites.limits</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/launchctl</string>
    <string>setenv</string>
    <string>VITEST_MAX_WORKERS</string>
    <string>${value}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`;

describe.skipIf(!hasPwsh || process.platform === 'win32')(
  'Check-Prerequisites.ps1 -Limits -Persist and -Remove',
  () => {
    let dir: string;
    let home: string;
    let proj: string;
    let linuxBin: string;
    let macBin: string;
    let worker: PwshWorker;

    // every tool the script looks for is a stub: the real node and npm start slowly, and a missing one makes pwsh scan
    // all modules for it
    const stubs = (name: string, bodies: Record<string, string>) => {
      const bin = path.join(dir, name);
      fs.mkdirSync(bin);
      const tools = {
        git: 'echo "git version 2.50.0"',
        node: 'echo v26.13.1',
        npm: 'echo 11.0.0',
        gh: 'echo "gh version 2.94.0"',
        ...bodies,
      };
      for (const [tool, body] of Object.entries(tools)) {
        fs.writeFileSync(path.join(bin, tool), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      }
      return bin;
    };

    // uname decides the OS, so both paths run on any Unix; launchctl keeps its state in the fake HOME
    beforeAll(() => {
      worker = new PwshWorker(SCRIPT);
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prereq-agent-'));
      // an empty working directory: a run in the folder with the stubs and homes is several times slower
      proj = path.join(dir, 'proj');
      fs.mkdirSync(proj);
      fs.writeFileSync(path.join(dir, 'meminfo'), `MemTotal:       ${30 * 1024 ** 2} kB\n`);
      linuxBin = stubs('linux', { uname: 'echo Linux', nproc: 'echo 16', systemctl: 'exit 1' });
      macBin = stubs('mac', {
        uname: 'echo Darwin',
        id: 'echo 501',
        ps: 'exit 0',
        sysctl: `case "$2" in hw.ncpu) echo 16;; hw.memsize) echo ${64 * 1024 ** 3};; esac`,
        launchctl: `case "$1" in
  getenv) [ -f "$HOME/launchd.env" ] && read -r l < "$HOME/launchd.env" && echo "$l";;
  setenv) echo "$3" > "$HOME/launchd.env"; echo "setenv $2 $3" >> "$HOME/launchctl.log";;
  unsetenv) : > "$HOME/launchd.env"; echo "unsetenv $2" >> "$HOME/launchctl.log";;
  bootout) echo "bootout $2" >> "$HOME/launchctl.log"; [ -f "$HOME/loaded" ] || exit 3;;
  print) [ -f "$HOME/stuck" ] || exit 113;;
esac`,
      });
    });
    afterAll(() => {
      worker.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    beforeEach(() => {
      home = fs.mkdtempSync(path.join(dir, 'home-'));
    });

    const run = async (bin: string, args: string[]) => {
      const env = { HOME: home, PATH: bin, CHECK_PREREQUISITES_PROC: dir };
      const r = await worker.run(args, { cwd: proj, env });
      return { code: r.status, out: r.stdout };
    };
    const mac = (...args: string[]) => run(macBin, args);

    const plist = () => path.join(home, 'Library/LaunchAgents', `${LABEL}.plist`);
    const writePlist = (text: string) => {
      fs.mkdirSync(path.dirname(plist()), { recursive: true });
      fs.writeFileSync(plist(), text);
    };
    const read = (file: string) => fs.readFileSync(file, 'utf8');
    const launchctlLog = () => read(path.join(home, 'launchctl.log'));

    it('Linux: ignores -Persist and -Remove with a message, -Remove writes no limit', async () => {
      const removed = await run(linuxBin, ['-Limits', '-Remove']);
      expect(removed.code).toBe(0);
      expect(removed.out).toContain('-Remove is ignored');
      expect(fs.readdirSync(home)).toEqual([]);

      const persisted = await run(linuxBin, ['-Limits', '-Persist']);
      expect(persisted.code).toBe(0);
      expect(persisted.out).toContain('-Persist is ignored');
      expect(fs.existsSync(path.join(home, 'Library'))).toBe(false);
      expect(fs.existsSync(path.join(home, '.config/environment.d'))).toBe(true);
    });

    it('-Persist writes one plist that only runs launchctl setenv at login, a second run changes nothing', async () => {
      const first = await mac('-Limits', '-Persist');
      expect(first.code).toBe(0);
      expect(fs.readdirSync(path.dirname(plist()))).toEqual([`${LABEL}.plist`]);
      expect(read(plist())).toBe(plistText(8));
      // the running session gets the value directly; the agent is not loaded before the next login
      expect(launchctlLog()).toBe('setenv VITEST_MAX_WORKERS 8\n');
      expect(first.out).not.toContain('does not survive a reboot');

      const mtime = fs.statSync(plist()).mtimeMs;
      expect((await mac('-Limits', '-Persist')).code).toBe(0);
      expect(fs.statSync(plist()).mtimeMs).toBe(mtime);
      expect(launchctlLog()).toBe('setenv VITEST_MAX_WORKERS 8\n');
    });

    it('-Check reports a missing, a current and a stale agent and changes none, -Limits alone leaves a stale one', async () => {
      await mac('-Limits');
      const missing = await mac('-Limits', '-Persist', '-Check');
      expect(missing.code).toBe(0);
      expect(missing.out).toContain('no LaunchAgent installed');
      expect(fs.existsSync(plist())).toBe(false);

      // -Check wins over -Remove
      writePlist(plistText(8));
      const current = await mac('-Limits', '-Remove', '-Check');
      expect(current.code).toBe(0);
      expect(current.out).toContain(`✓ VITEST_MAX_WORKERS=8 in LaunchAgent ${plist()}`);
      expect(read(plist())).toBe(plistText(8));
      expect(launchctlLog()).toBe('setenv VITEST_MAX_WORKERS 8\n');

      writePlist(plistText(15));
      const stale = await mac('-Check');
      expect(stale.code).toBe(1);
      expect(stale.out).toContain(`LaunchAgent ${plist()}: 15, should be 8`);
      // the summary names the switch that updates the agent: -Limits alone does not
      expect(stale.out.split('=== Summary ===')[1]).toContain('-Limits -Persist');
      const plain = await mac('-Limits');
      expect(plain.code).toBe(0);
      expect(plain.out).toContain('stale (15, should be 8)');
      expect(read(plist())).toBe(plistText(15));
    });

    it('a plist with the right value that never runs is stale, -Persist repairs it', async () => {
      const disabled = plistText(8).replace('<true/>', '<false/>');
      writePlist(disabled);
      const check = await mac('-Check');
      expect(check.code).toBe(1);
      expect(check.out).toContain(`LaunchAgent ${plist()}: other content, should be 8`);
      expect(read(plist())).toBe(disabled);
      expect((await mac('-Limits', '-Persist')).code).toBe(0);
      expect(read(plist())).toBe(plistText(8));
    });

    it.each([
      ['a loaded agent', ['loaded'], 0],
      ['an agent that is not loaded yet', [], 0],
      ['an agent that stays loaded', ['stuck'], 1],
    ])('-Remove deletes the plist, boots out and unsets the value: %s', async (_, state, code) => {
      writePlist(plistText(8));
      for (const file of state) fs.writeFileSync(path.join(home, file), '');

      expect((await mac('-Limits', '-Remove')).code).toBe(code);
      expect(fs.existsSync(plist())).toBe(false);
      expect(launchctlLog()).toBe(`bootout gui/501/${LABEL}\nunsetenv VITEST_MAX_WORKERS\n`);
    });

    it.each([[['-Persist']], [['-Remove']], [['-Limits', '-Persist', '-Remove']]])(
      'refuses %j and changes nothing',
      async (args) => {
        const r = await mac(...args);
        expect(r.code).toBe(1);
        expect(r.out).toContain('nothing was changed');
        expect(fs.readdirSync(home)).toEqual([]);
      },
    );
  },
);
