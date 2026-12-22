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
const pwshProbe = spawnSync('sh', ['-c', 'command -v pwsh'], { encoding: 'utf8' });
const hasPwsh = pwshProbe.status === 0;
const pwshPath = pwshProbe.stdout.trim();
const hasPwshWin =
  process.platform === 'win32' &&
  spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).status === 0;

// An agent file in the old apm-hub source format: apm-hub needed apmw for it, GravionLabs/skills ships no agents.
const SOURCE =
  "---\nname: explorer\ntools: ['read']\nmetadata:\n  claude:\n    tools: [Read]\n---\n\nBody.\n";

describe.skipIf(!hasPwsh || process.platform === 'win32')('Check-Prerequisites.ps1', () => {
  let dir: string;
  let home: string;
  let proj: string;
  let full: string;
  let noNode: string;
  // one pwsh worker runs the script in-process per call; each call gets its own HOME and PATH
  let worker: PwshWorker;

  const linkTools = (target: string, tools: string[]) => {
    fs.mkdirSync(target);
    for (const tool of tools) {
      const found = spawnSync('sh', ['-c', `command -v ${tool}`], {
        encoding: 'utf8',
      }).stdout.trim();
      if (found) fs.symlinkSync(found, path.join(target, tool));
    }
    fs.symlinkSync(pwshPath, path.join(target, 'pwsh'));
  };

  beforeAll(() => {
    worker = new PwshWorker(SCRIPT);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prereq-'));
    full = path.join(dir, 'full');
    noNode = path.join(dir, 'no-node');
    linkTools(full, ['git', 'node', 'npm', 'uname', 'sh']);
    linkTools(noNode, ['git', 'uname', 'sh']);
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(dir, 'home-'));
    proj = fs.mkdtempSync(path.join(dir, 'proj-'));
  });

  const run = async (pathDir: string, env: Record<string, string> = {}, args: string[] = []) => {
    const r = await worker.run(args, { cwd: proj, env: { HOME: home, PATH: pathDir, ...env } });
    return { code: r.status, out: r.stdout };
  };

  it('passes with the core tools, ignores old agent files and lists a missing pinax under -Full', async () => {
    fs.mkdirSync(path.join(home, '.claude/agents'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude/agents/explorer.md'), SOURCE);
    const r = await run(full, {}, ['-Full']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('pinax : NOT FOUND');
    expect(r.out).toContain('cargo install --git https://github.com/GravionLabs/pinax');
    expect(r.out).not.toContain('apmw');
    expect(r.out).not.toMatch(/dromos|apm-hub/i);
  });

  const withGh = (version: string) => {
    const bin = path.join(dir, `gh-${version}`);
    linkTools(bin, ['git', 'node', 'npm', 'uname', 'sh']);
    fs.writeFileSync(
      path.join(bin, 'gh'),
      `#!/bin/sh\necho "gh version ${version} (2026-01-01)"\n`,
      {
        mode: 0o755,
      },
    );
    return bin;
  };

  it('reports gh and recommends 2.94 when it is older, without failing', async () => {
    const r = await run(withGh('2.91.0'));
    expect(r.code).toBe(0);
    expect(r.out).toContain('gh version 2.91.0');
    expect(r.out).toContain('2.94+ recommended');
  });

  it('reports gh 2.94 without the recommendation note', async () => {
    const r = await run(withGh('2.94.0'));
    expect(r.code).toBe(0);
    expect(r.out).toContain('gh version 2.94.0');
    expect(r.out).not.toContain('recommended');
  });

  it('fails and names Node.js when node is missing', async () => {
    const r = await run(noNode);
    expect(r.code).toBe(1);
    expect(r.out).toContain('Node.js');
  });

  describe('Node.js version', () => {
    const withNode = (version: string) => {
      const bin = path.join(dir, `node-${version}`);
      if (!fs.existsSync(bin)) {
        linkTools(bin, ['git', 'npm', 'uname', 'sh']);
        fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\necho "v${version}"\n`, {
          mode: 0o755,
        });
      }
      return bin;
    };

    it.each([
      ['older than the default without .nvmrc', undefined, '24.18.0', '26 from current LTS'],
      ['the default without .nvmrc', undefined, '26.13.1', undefined],
      ['older than .nvmrc', 'v28\n', '26.13.1', '28 from .nvmrc'],
      ['older in the minor than .nvmrc', '26.14\n', '26.13.1', '26.14 from .nvmrc'],
      ['newer than .nvmrc', '24\n', '26.13.1', undefined],
      ['an alias in .nvmrc', 'lts/*\n', '24.18.0', '26 from current LTS'],
    ])('%s', async (_name, nvmrc, version, warning) => {
      if (nvmrc) fs.writeFileSync(path.join(proj, '.nvmrc'), nvmrc);
      const r = await run(withNode(version));
      expect(r.code).toBe(0);
      expect(r.out).toContain(`v${version}`);
      if (warning) {
        expect(r.out).toContain(`older than ${warning}`);
        expect(r.out).toContain('nvm install');
      } else expect(r.out).not.toContain('older than');
    });
  });

  describe('ast-grep with sgconfig.yml', () => {
    it('fails and names ast-grep when sgconfig.yml exists and ast-grep is missing', async () => {
      fs.writeFileSync(path.join(proj, 'sgconfig.yml'), 'ruleDirs:\n  - rules\n');
      const r = await run(full);
      expect(r.code).toBe(1);
      expect(r.out).toContain('ast-grep');
    });

    it('passes without sgconfig.yml and ignores a sg binary', async () => {
      const r = await run(full);
      expect(r.code).toBe(0);
      expect(r.out).not.toContain('ast-grep');
    });

    it('passes with sgconfig.yml when ast-grep is installed', async () => {
      fs.writeFileSync(path.join(proj, 'sgconfig.yml'), 'ruleDirs:\n  - rules\n');
      const withTool = path.join(dir, 'with-ast-grep');
      linkTools(withTool, ['git', 'node', 'npm', 'uname', 'sh']);
      const fake = path.join(withTool, 'ast-grep');
      fs.writeFileSync(fake, '#!/bin/sh\necho "ast-grep 0.0.0"\n', { mode: 0o755 });
      const r = await run(withTool);
      expect(r.code).toBe(0);
      expect(r.out).toContain('ast-grep');
    });
  });

  describe('actionlint, zizmor and shellcheck with .github/workflows/', () => {
    it('fails and names the three tools when .github/workflows exists and they are missing', async () => {
      fs.mkdirSync(path.join(proj, '.github/workflows'), { recursive: true });
      const r = await run(full);
      expect(r.code).toBe(1);
      for (const tool of ['actionlint', 'zizmor', 'shellcheck']) expect(r.out).toContain(tool);
    });

    it('passes without .github/workflows and does not mention them', async () => {
      const r = await run(full);
      expect(r.code).toBe(0);
      for (const tool of ['actionlint', 'zizmor', 'shellcheck']) expect(r.out).not.toContain(tool);
    });

    it('passes with .github/workflows when all three are installed', async () => {
      fs.mkdirSync(path.join(proj, '.github/workflows'), { recursive: true });
      const withTools = path.join(dir, 'with-workflow-tools');
      linkTools(withTools, ['git', 'node', 'npm', 'uname', 'sh']);
      for (const tool of ['actionlint', 'zizmor', 'shellcheck']) {
        fs.writeFileSync(path.join(withTools, tool), `#!/bin/sh\necho "${tool} 0.0.0"\n`, {
          mode: 0o755,
        });
      }
      const r = await run(withTools);
      expect(r.code).toBe(0);
    });
  });

  describe('Android toolchain with src-tauri/gen/android', () => {
    const TARGETS = [
      'aarch64-linux-android',
      'armv7-linux-androideabi',
      'i686-linux-android',
      'x86_64-linux-android',
    ];
    let sdk: string;
    let jdk17: string;
    let jdk11: string;
    let noX86: string;

    const stub = (file: string, body: string) =>
      fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });

    // java prints its version on stderr, like the real one
    const toolchain = (name: string, javaVersion: string, targets: string[]) => {
      const bin = path.join(dir, name);
      linkTools(bin, ['git', 'node', 'npm', 'uname', 'sh']);
      stub(path.join(bin, 'java'), `echo 'openjdk version "${javaVersion}" 2024-01-16' >&2`);
      stub(path.join(bin, 'rustup'), targets.map((t) => `echo ${t}`).join('\n'));
      return bin;
    };

    beforeAll(() => {
      jdk17 = toolchain('jdk17', '17.0.10', TARGETS);
      jdk11 = toolchain('jdk11', '11.0.22', TARGETS);
      noX86 = toolchain('no-x86', '21', TARGETS.slice(0, 3));
      sdk = path.join(dir, 'sdk');
      for (const part of [
        'cmdline-tools/latest/bin',
        'platform-tools',
        'platforms/android-35',
        'build-tools/35.0.0',
        'ndk/27.2.12479018',
      ]) {
        fs.mkdirSync(path.join(sdk, part), { recursive: true });
      }
      stub(path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager'), 'exit 0');
    });

    const tauri = () => fs.mkdirSync(path.join(proj, 'src-tauri/gen/android'), { recursive: true });
    const gradle = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(path.join(proj, file)), { recursive: true });
      fs.writeFileSync(path.join(proj, file), content);
    };

    it('fails and names the JDK with an install hint when java is missing', async () => {
      tauri();
      const r = await run(full, { ANDROID_HOME: sdk });
      expect(r.code).toBe(1);
      expect(r.out).toContain('• JDK : NOT FOUND');
      expect(r.out).toContain('openjdk-17-jdk');
    });

    it('passes with a JDK 17, the SDK, the NDK and the four targets', async () => {
      tauri();
      const r = await run(jdk17, { ANDROID_HOME: sdk, JAVA_HOME: '/opt/jdk17' });
      expect(r.code).toBe(0);
      expect(r.out).toContain('17.0.10');
      expect(r.out).toContain('JAVA_HOME: /opt/jdk17');
      expect(r.out).toContain('android-35, build-tools 35.0.0');
      expect(r.out).toContain('27.2.12479018');
    });

    it('counts a JDK 11 as missing and says it is too old', async () => {
      tauri();
      const r = await run(jdk11, { ANDROID_HOME: sdk });
      expect(r.code).toBe(1);
      expect(r.out).toContain('• JDK : too old, need 17+');
    });

    it('names a missing Rust target with the command that adds it', async () => {
      tauri();
      const r = await run(noX86, { ANDROID_HOME: sdk });
      expect(r.code).toBe(1);
      expect(r.out).toContain('rustup target add x86_64-linux-android');
      expect(r.out).not.toContain('rustup target add aarch64-linux-android');
    });

    it('names the missing SDK parts and the NDK of the default SDK folder', async () => {
      tauri();
      fs.mkdirSync(path.join(home, 'Android/Sdk/platform-tools'), { recursive: true });
      // macOS has its own default folder
      fs.mkdirSync(path.join(home, 'Library/Android/sdk/platform-tools'), { recursive: true });
      const r = await run(jdk17);
      expect(r.code).toBe(1);
      expect(r.out).toContain(
        'missing cmdline-tools/latest/bin/sdkmanager, platforms/android-*, build-tools/*',
      );
      expect(r.out).toContain('• Android NDK : NOT FOUND');
    });

    it.each([
      ['app/build.gradle.kts', 'plugins {\n  id("com.android.application")\n}\n'],
      ['android/lib/build.gradle', "apply plugin: 'com.android.library'\n"],
      ['app/build.gradle.kts', 'plugins {\n  alias(libs.plugins.android.application)\n}\n'],
    ])('requires JDK and SDK but no NDK or targets for %s', async (file, content) => {
      gradle(file, content);
      const r = await run(full, { ANDROID_SDK_ROOT: sdk });
      expect(r.code).toBe(1);
      expect(r.out).toContain('• JDK : NOT FOUND');
      expect(r.out).toContain('✓ Android SDK');
      expect(r.out).not.toMatch(/NDK|rustup/);
    });

    it('checks nothing for a Gradle project without an applied Android plugin', async () => {
      gradle('build.gradle', "plugins {\n  id 'java'\n}\n// id 'com.android.application'\n");
      gradle(
        'app/build.gradle.kts',
        'plugins {\n  id("com.android.application") version "8.7.0" apply false\n}\n',
      );
      gradle('node_modules/lib/build.gradle', "apply plugin: 'com.android.library'\n");
      gradle('a/b/c/build.gradle', "apply plugin: 'com.android.library'\n");
      const r = await run(full);
      expect(r.code).toBe(0);
      expect(r.out).not.toMatch(/JDK|Android/);
    });

    describe('-AutoInstall', () => {
      const NDK = 'ndk;27.2.12479018';
      let bin: string;
      let sdkLog: string;
      let rustupLog: string;

      const autoInstall = (env: Record<string, string>) =>
        worker
          .run(['-AutoInstall'], { cwd: proj, env: { HOME: home, PATH: bin, ...env } })
          .then((r) => ({ code: r.status, out: r.stdout }));
      const lines = (file: string) =>
        fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];

      beforeAll(() => {
        bin = path.join(dir, 'auto-install');
        linkTools(bin, ['git', 'node', 'npm', 'uname', 'sh', 'mkdir', 'tr']);
        stub(path.join(bin, 'java'), `echo 'openjdk version "17.0.10" 2024-01-16' >&2`);
        // x86_64 is missing; `target add` is logged
        rustupLog = path.join(dir, 'rustup.log');
        stub(
          path.join(bin, 'rustup'),
          `if [ "$2" = add ]; then echo "$*" >> '${rustupLog}'; else\n${TARGETS.slice(0, 3)
            .map((t) => `echo ${t}`)
            .join('\n')}\nfi`,
        );
      });

      // an SDK with cmdline-tools, platform-tools and build-tools but no platform and no NDK; sdkmanager logs its
      // arguments and creates the folder of each package like the real one
      const partialSdk = () => {
        const root = path.join(home, 'sdk');
        sdkLog = path.join(home, 'sdkmanager.log');
        for (const part of ['cmdline-tools/latest/bin', 'platform-tools', 'build-tools/36.0.0']) {
          fs.mkdirSync(path.join(root, part), { recursive: true });
        }
        stub(
          path.join(root, 'cmdline-tools/latest/bin/sdkmanager'),
          `echo "$*" >> '${sdkLog}'\nfor a in "$@"; do case "$a" in --sdk_root=*) r="\${a#--sdk_root=}";; --*) ;; *) mkdir -p "$r/$(printf '%s' "$a" | tr ';' /)";; esac; done`,
        );
        return root;
      };

      it.each([
        ['without a compileSdk', undefined, 'platforms;android-36'],
        ['with compileSdk = 35', 'android {\n    compileSdk = 35\n}\n', 'platforms;android-35'],
      ])(
        'accepts the licenses, then installs platform and NDK in one sdkmanager call %s',
        async (_name, buildFile, platform) => {
          tauri();
          if (buildFile) gradle('src-tauri/gen/android/app/build.gradle.kts', buildFile);
          const sdkRoot = partialSdk();
          const r = await autoInstall({ ANDROID_HOME: sdkRoot });
          expect(r.code).toBe(1);
          expect(lines(sdkLog)).toEqual([
            `--sdk_root=${sdkRoot} --licenses`,
            `--sdk_root=${sdkRoot} ${platform} ${NDK}`,
          ]);
          expect(lines(rustupLog).at(-1)).toBe('target add x86_64-linux-android');
          expect(r.out).toContain(`export ANDROID_HOME="${sdkRoot}"`);
          expect(r.out).toContain(`export NDK_HOME="${sdkRoot}/ndk/27.2.12479018"`);
        },
      );

      // macOS installs the cmdline-tools with brew, not from the zip
      it.skipIf(process.platform === 'darwin')(
        'aborts the SDK install on a checksum mismatch of the cmdline-tools zip and leaves the SDK folder unchanged',
        async () => {
          tauri();
          const sdkRoot = path.join(home, 'sdk');
          fs.mkdirSync(sdkRoot);
          fs.writeFileSync(path.join(sdkRoot, 'keep.txt'), 'x');
          const zip = path.join(home, 'tampered.zip');
          fs.writeFileSync(zip, 'not the pinned zip');
          const r = await autoInstall({
            ANDROID_HOME: sdkRoot,
            CHECK_PREREQUISITES_CMDLINE_TOOLS_ZIP: zip,
          });
          expect(r.code).toBe(1);
          expect(r.out).toContain('Checksum mismatch');
          expect(fs.readdirSync(sdkRoot, { recursive: true })).toEqual(['keep.txt']);
          expect(r.out).not.toContain('export ANDROID_HOME');
        },
      );

      it('never installs the SDK into the repository', async () => {
        tauri();
        spawnSync('git', ['init', '-q', proj]);
        // the real path, like the git toplevel (on macOS the temp folder is below a symlink)
        const sdkRoot = path.join(fs.realpathSync(proj), 'android-sdk');
        // without the guard the zip check fails instead of a download
        const zip = path.join(home, 'tampered.zip');
        fs.writeFileSync(zip, 'not the pinned zip');
        const r = await autoInstall({
          ANDROID_HOME: sdkRoot,
          CHECK_PREREQUISITES_CMDLINE_TOOLS_ZIP: zip,
        });
        expect(r.code).toBe(1);
        expect(r.out).toContain('inside the repository');
        expect(fs.existsSync(sdkRoot)).toBe(false);
      });
    });
  });

  describe('machine limits (-Limits, -Check)', () => {
    const GiB_KB = 1024 * 1024;
    let linuxBin: string;
    let macBin: string;

    const stub = (file: string, body: string) =>
      fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    // sh builtins only: the PATH of a run has no cat
    const printFile = (file: string) =>
      `{ [ -f "${file}" ] && while IFS= read -r l; do echo "$l"; done < "${file}"; } || true`;

    // uname decides the OS, so both paths run on any Unix; the stubs keep their state in the fake HOME
    beforeAll(() => {
      linuxBin = path.join(dir, 'limits-linux');
      linkTools(linuxBin, ['git', 'node', 'npm', 'sh']);
      stub(path.join(linuxBin, 'uname'), 'echo Linux');
      stub(path.join(linuxBin, 'nproc'), 'echo "$FAKE_CORES"');
      stub(
        path.join(linuxBin, 'systemctl'),
        `case "$2" in\n  show-environment) echo PATH=/usr/bin; ${printFile('$HOME/systemd.env')};;\n  set-environment) echo "$3" >> "$HOME/systemd.env"; echo "set-environment $3" >> "$HOME/systemctl.log";;\nesac`,
      );

      macBin = path.join(dir, 'limits-mac');
      linkTools(macBin, ['git', 'node', 'npm', 'sh']);
      stub(path.join(macBin, 'uname'), 'echo Darwin');
      stub(
        path.join(macBin, 'sysctl'),
        'case "$2" in hw.ncpu) echo "$FAKE_CORES";; hw.memsize) echo "$FAKE_MEMSIZE";; esac',
      );
      stub(
        path.join(macBin, 'launchctl'),
        `case "$1" in\n  getenv) ${printFile('$HOME/launchd.env')};;\n  setenv) echo "$3" > "$HOME/launchd.env"; echo "setenv $2 $3" >> "$HOME/launchctl.log";;\n  unsetenv) : > "$HOME/launchd.env"; echo "unsetenv $2" >> "$HOME/launchctl.log";;\n  bootout) echo "bootout $2" >> "$HOME/launchctl.log"; [ -f "$HOME/loaded" ] || exit 3;;\n  print) [ -f "$HOME/stuck" ] || exit 113;;\nesac`,
      );
      stub(path.join(macBin, 'id'), 'echo 501');
      stub(path.join(macBin, 'ps'), printFile('$HOME/ps.txt'));
    });

    const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
    const write = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    };

    // a fake /proc with meminfo and one process per entry: [pid, comm, environ]
    const linux = (args: string[], cores = 16, memKb = 30 * GiB_KB, procs: string[][] = []) => {
      const proc = path.join(home, 'proc');
      write(path.join(proc, 'meminfo'), `MemTotal:       ${memKb} kB\nMemFree: 1 kB\n`);
      for (const [pid, comm, environ] of procs) {
        write(path.join(proc, pid, 'comm'), `${comm}\n`);
        write(path.join(proc, pid, 'environ'), environ);
      }
      return run(linuxBin, { CHECK_PREREQUISITES_PROC: proc, FAKE_CORES: `${cores}` }, args);
    };
    const mac = (args: string[]) =>
      run(macBin, { FAKE_CORES: '16', FAKE_MEMSIZE: `${64 * 1024 ** 3}` }, args);

    // 16 cores with 30 GB (4) and 64 GB (8) are the Linux and macOS cases below
    it.each([
      [2, 4, 1],
      [64, 256, 32],
    ])('derives the workers from %i cores and %i GB', async (cores, gb, workers) => {
      const r = await linux(['-Check'], cores, gb * GiB_KB);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`should be ${workers}`);
    });

    it('Linux: -Check changes nothing, -Limits updates the key where it is set and the systemd environment, a second run changes nothing', async () => {
      const envD = path.join(home, '.config/environment.d');
      const other = path.join(envD, '10-other.conf');
      const unrelated = path.join(envD, '20-unrelated.conf');
      write(other, 'FOO=bar\nVITEST_MAX_WORKERS=15\n');
      write(unrelated, 'BAR=1\n');
      const procs = [
        ['100', 'poimen', 'HOME=/h\0DISPLAY=:0\0'],
        ['101', 'fresh', 'WAYLAND_DISPLAY=wayland-0\0VITEST_MAX_WORKERS=4\0'],
        ['102', 'daemon', 'HOME=/h\0'],
      ];

      const check = await linux(['-Check'], 16, 30 * GiB_KB, procs);
      expect(check.code).toBe(1);
      expect(check.out).toContain('15, should be 4');
      expect(check.out).toMatch(/without VITEST_MAX_WORKERS=4 .*: poimen\s*$/m);
      expect(read(other)).toBe('FOO=bar\nVITEST_MAX_WORKERS=15\n');
      expect(fs.existsSync(path.join(home, 'systemctl.log'))).toBe(false);

      const first = await linux(['-Limits'], 16, 30 * GiB_KB, procs);
      expect(first.code).toBe(0);
      expect(read(other)).toBe('FOO=bar\nVITEST_MAX_WORKERS=4\n');
      expect(read(unrelated)).toBe('BAR=1\n');
      expect(fs.readdirSync(envD).sort()).toEqual(['10-other.conf', '20-unrelated.conf']);
      expect(read(path.join(home, 'systemctl.log'))).toBe('set-environment VITEST_MAX_WORKERS=4\n');

      const mtime = fs.statSync(other).mtimeMs;
      const second = await linux(['-Limits'], 16, 30 * GiB_KB, procs);
      expect(second.code).toBe(0);
      expect(fs.statSync(other).mtimeMs).toBe(mtime);
      expect(read(path.join(home, 'systemctl.log'))).toBe('set-environment VITEST_MAX_WORKERS=4\n');
      expect((await linux(['-Check'])).code).toBe(0);
    });

    it('Linux: -Limits creates its own environment.d file when no file sets the key', async () => {
      const r = await linux(['-Limits']);
      expect(r.code).toBe(0);
      expect(read(path.join(home, '.config/environment.d/gravionlabs-limits.conf'))).toBe(
        'VITEST_MAX_WORKERS=4\n',
      );
      expect(fs.existsSync(path.join(home, 'Library'))).toBe(false);
    });

    it('Linux: ignores -Persist and -Remove with a message, -Remove writes no limit', async () => {
      const removed = await linux(['-Limits', '-Remove']);
      expect(removed.code).toBe(0);
      expect(removed.out).toContain('-Remove is ignored');
      expect(fs.existsSync(path.join(home, '.config'))).toBe(false);
      expect(fs.existsSync(path.join(home, '.cargo'))).toBe(false);

      const persisted = await linux(['-Limits', '-Persist']);
      expect(persisted.code).toBe(0);
      expect(persisted.out).toContain('-Persist is ignored');
      expect(fs.existsSync(path.join(home, 'Library'))).toBe(false);
      expect(fs.existsSync(path.join(home, '.config/environment.d'))).toBe(true);
    });

    describe('Cargo and Gradle files', () => {
      const cargo = () => path.join(home, '.cargo/config.toml');
      const gradle = () => path.join(home, '.gradle/gradle.properties');

      it('merges into existing files, keeps every other key, a second run changes nothing', async () => {
        const cargoBefore =
          '# mine\n[net]\nretry = 3\n\n[build]\ntarget-dir = "t"\njobs = 32 # all\nrustflags = ["-C", "x"]\n\n[profile.dev]\ndebug = 0\n';
        const gradleBefore =
          'org.gradle.jvmargs=-Xmx4g\r\norg.gradle.workers.max = 16\r\norg.gradle.caching=true\r\n';
        write(cargo(), cargoBefore);
        write(gradle(), gradleBefore);

        const check = await linux(['-Check']);
        expect(check.code).toBe(1);
        expect(check.out).toContain('Cargo [build] jobs');
        expect(check.out).toContain('16, should be 4');
        expect(read(cargo())).toBe(cargoBefore);
        expect(read(gradle())).toBe(gradleBefore);

        const first = await linux(['-Limits']);
        expect(first.code).toBe(0);
        expect(read(cargo())).toBe(
          '# mine\n[net]\nretry = 3\n\n[build]\ntarget-dir = "t"\njobs = 8\nrustflags = ["-C", "x"]\n\n[profile.dev]\ndebug = 0\n',
        );
        expect(read(gradle())).toBe(
          'org.gradle.jvmargs=-Xmx4g\r\norg.gradle.workers.max=4\r\norg.gradle.caching=true\r\norg.gradle.daemon.idletimeout=900000\r\n',
        );

        const mtimes = [cargo(), gradle()].map((f) => fs.statSync(f).mtimeMs);
        const second = await linux(['-Limits']);
        expect(second.code).toBe(0);
        expect([cargo(), gradle()].map((f) => fs.statSync(f).mtimeMs)).toEqual(mtimes);
        expect((await linux(['-Check'])).code).toBe(0);
      });

      it('creates both files, adds [build] to a Cargo file without one, never writes jvmargs', async () => {
        const created = await linux(['-Limits']);
        expect(created.code).toBe(0);
        expect(read(cargo())).toBe('[build]\njobs = 8\n');
        expect(read(gradle())).toBe(
          'org.gradle.workers.max=4\norg.gradle.daemon.idletimeout=900000\n',
        );
        expect(read(gradle())).not.toContain('jvmargs');

        write(cargo(), '[net]\nretry = 3');
        const added = await linux(['-Limits', '-Check']);
        expect(added.code).toBe(1);
        expect(read(cargo())).toBe('[net]\nretry = 3');
        expect((await linux(['-Limits'])).code).toBe(0);
        expect(read(cargo())).toBe('[net]\nretry = 3\n\n[build]\njobs = 8\n');
      });

      it('floors the Cargo jobs at 2', async () => {
        const r = await linux(['-Limits'], 2, 4 * GiB_KB);
        expect(r.code).toBe(0);
        expect(read(cargo())).toBe('[build]\njobs = 2\n');
        expect(read(gradle())).toContain('org.gradle.workers.max=1\n');
      });
    });

    it('macOS: -Check changes nothing, -Limits runs launchctl setenv and writes no environment file, a second run changes nothing', async () => {
      write(
        path.join(home, 'ps.txt'),
        [
          '  200 /Applications/Poimen.app/Contents/MacOS/poimen HOME=/h',
          '  201 /Applications/Fresh.app/Contents/MacOS/fresh VITEST_MAX_WORKERS=8 HOME=/h',
          '  202 /usr/sbin/daemon HOME=/h',
        ].join('\n') + '\n',
      );

      const check = await mac(['-Check']);
      expect(check.code).toBe(1);
      expect(check.out).toMatch(/without VITEST_MAX_WORKERS=8 .*: Poimen\s*$/m);
      expect(fs.existsSync(path.join(home, 'launchctl.log'))).toBe(false);

      const first = await mac(['-Limits']);
      expect(first.code).toBe(0);
      expect(read(path.join(home, 'launchctl.log'))).toBe('setenv VITEST_MAX_WORKERS 8\n');
      expect(first.out).toContain('does not survive a reboot');
      // the running session only: nothing below ~/Library
      expect(fs.existsSync(path.join(home, 'Library'))).toBe(false);

      const second = await mac(['-Limits']);
      expect(second.code).toBe(0);
      expect(read(path.join(home, 'launchctl.log'))).toBe('setenv VITEST_MAX_WORKERS 8\n');
      expect((await mac(['-Check'])).code).toBe(0);
    });

    describe('macOS LaunchAgent (-Persist, -Remove)', () => {
      const label = 'com.gravionlabs.check-prerequisites.limits';
      const plist = () => path.join(home, 'Library/LaunchAgents', `${label}.plist`);
      const logFile = () => path.join(home, 'launchctl.log');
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

      it('-Persist writes one plist that only runs launchctl setenv at login, a second run changes nothing', async () => {
        const first = await mac(['-Limits', '-Persist']);
        expect(first.code).toBe(0);
        expect(fs.readdirSync(path.dirname(plist()))).toEqual([`${label}.plist`]);
        expect(read(plist())).toBe(plistText(8));
        // the running session gets the value directly; the agent is not loaded before the next login
        expect(read(logFile())).toBe('setenv VITEST_MAX_WORKERS 8\n');
        expect(first.out).not.toContain('does not survive a reboot');

        const mtime = fs.statSync(plist()).mtimeMs;
        expect((await mac(['-Limits', '-Persist'])).code).toBe(0);
        expect(fs.statSync(plist()).mtimeMs).toBe(mtime);
        expect(read(logFile())).toBe('setenv VITEST_MAX_WORKERS 8\n');
      });

      it('-Check reports a missing, a current and a stale agent and changes none, -Limits alone leaves a stale one', async () => {
        await mac(['-Limits']);
        const missing = await mac(['-Limits', '-Persist', '-Check']);
        expect(missing.code).toBe(0);
        expect(missing.out).toContain('no LaunchAgent installed');
        expect(fs.existsSync(plist())).toBe(false);

        await mac(['-Limits', '-Persist']);
        // -Check wins over -Remove
        const current = await mac(['-Limits', '-Remove', '-Check']);
        expect(current.code).toBe(0);
        expect(read(logFile())).toBe('setenv VITEST_MAX_WORKERS 8\n');
        expect(current.out).toContain(`✓ VITEST_MAX_WORKERS=8 in LaunchAgent ${plist()}`);

        write(plist(), plistText(15));
        const stale = await mac(['-Check']);
        expect(stale.code).toBe(1);
        expect(stale.out).toContain(`LaunchAgent ${plist()}: 15, should be 8`);
        const plain = await mac(['-Limits']);
        expect(plain.code).toBe(0);
        expect(plain.out).toContain('stale (15, should be 8)');
        expect(read(plist())).toBe(plistText(15));

        // the right value in a plist that never runs is no working agent
        write(plist(), plistText(8).replace('<true/>', '<false/>'));
        expect((await mac(['-Check'])).code).toBe(1);
        expect((await mac(['-Limits', '-Persist'])).code).toBe(0);
        expect(read(plist())).toBe(plistText(8));
      });

      it.each([
        ['a loaded agent', ['loaded'], 0],
        ['an agent that is not loaded yet', [], 0],
        ['an agent that stays loaded', ['stuck'], 1],
      ])(
        '-Remove deletes the plist, boots out and unsets the value: %s',
        async (_, state, code) => {
          await mac(['-Limits', '-Persist']);
          for (const file of state) write(path.join(home, file), '');
          write(path.join(home, 'launchctl.log'), '');

          expect((await mac(['-Limits', '-Remove'])).code).toBe(code);
          expect(fs.existsSync(plist())).toBe(false);
          expect(read(logFile())).toBe(`bootout gui/501/${label}\nunsetenv VITEST_MAX_WORKERS\n`);
        },
      );

      it.each([[['-Persist']], [['-Remove']], [['-Limits', '-Persist', '-Remove']]])(
        'refuses %j and changes nothing',
        async (args) => {
          const r = await mac(args);
          expect(r.code).toBe(1);
          expect(r.out).toContain('nothing was changed');
          expect(fs.readdirSync(home)).toEqual([]);
        },
      );
    });
  });

  describe('gitleaks with .gitleaks.toml', () => {
    it('fails and names gitleaks with an install hint when .gitleaks.toml exists and it is missing', async () => {
      fs.writeFileSync(path.join(proj, '.gitleaks.toml'), '[extend]\nuseDefault = true\n');
      const r = await run(full);
      expect(r.code).toBe(1);
      expect(r.out).toContain('gitleaks');
      expect(r.out).toContain('Gitleaks.Gitleaks');
    });

    it('passes without .gitleaks.toml and does not mention gitleaks', async () => {
      const r = await run(full);
      expect(r.code).toBe(0);
      expect(r.out).not.toContain('gitleaks');
    });

    it('passes with .gitleaks.toml when gitleaks is installed', async () => {
      fs.writeFileSync(path.join(proj, '.gitleaks.toml'), '[extend]\nuseDefault = true\n');
      const withTool = path.join(dir, 'with-gitleaks');
      linkTools(withTool, ['git', 'node', 'npm', 'uname', 'sh']);
      fs.writeFileSync(path.join(withTool, 'gitleaks'), '#!/bin/sh\necho "8.0.0"\n', {
        mode: 0o755,
      });
      const r = await run(withTool);
      expect(r.code).toBe(0);
    });
  });
});

// the real user environment of the machine: a single spawn, the earlier value is restored
describe.runIf(hasPwshWin)('Check-Prerequisites.ps1 -Limits on Windows', () => {
  const userValue = (set?: string) =>
    spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-Command',
        set === undefined
          ? "[Environment]::GetEnvironmentVariable('VITEST_MAX_WORKERS', 'User')"
          : `[Environment]::SetEnvironmentVariable('VITEST_MAX_WORKERS', ${set ? `'${set}'` : '$null'}, 'User')`,
      ],
      { encoding: 'utf8' },
    ).stdout.trim();

  it('sets VITEST_MAX_WORKERS in the user environment and ignores -Persist', () => {
    const before = userValue();
    // the Cargo and Gradle files go to a temporary home, never to the real one
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'limits-home-'));
    try {
      const r = spawnSync('pwsh', ['-NoProfile', '-File', SCRIPT, '-Limits', '-Persist'], {
        encoding: 'utf8',
        env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
      });
      const value = userValue();
      expect(value).toMatch(/^[1-9]\d*$/);
      expect(r.stdout).toContain(`VITEST_MAX_WORKERS=${value}`);
      expect(r.stdout).toContain('-Persist is ignored');
      expect(fs.existsSync(path.join(fakeHome, 'Library'))).toBe(false);
      expect(fs.existsSync(path.join(fakeHome, '.cargo', 'config.toml'))).toBe(true);
      expect(fs.existsSync(path.join(fakeHome, '.gradle', 'gradle.properties'))).toBe(true);
    } finally {
      userValue(before);
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
