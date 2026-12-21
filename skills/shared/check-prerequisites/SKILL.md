---
name: check-prerequisites
description: 'Check that the tools the GravionLabs skills need (pwsh 7+, Git, Node.js, npm; optionally gh, jq, yq, ast-grep, Python 3) are installed, and install missing ones. Use when setting up an environment.'
---

Verify the environment for the GravionLabs skills. Paths to `scripts/` are relative to this skill's directory.

- Run `pnpm run check` to execute the local build, formatting, manifest, skill-report, and test checks.
- **Core/runtime** (always): PowerShell 7+, Git, Node.js, npm
- **Node.js version:** compared with `.nvmrc` (working directory, else git toplevel), without one with 26; an older one is a warning with the `nvm` command to switch, never a missing tool.
- **Required with `sgconfig.yml`** (git toplevel or working directory, even without `-Full`): `ast-grep`; a missing one exits 1 and `-AutoInstall` installs it. The binary is `ast-grep`, never `sg` (shadow-utils on Linux).
- **Required with `.github/workflows/`** (git toplevel or working directory, even without `-Full`): `actionlint`, `zizmor`, `shellcheck`; a missing one exits 1 with an install hint and `-AutoInstall` installs it (zizmor via `pipx` or `brew`, actionlint via `brew` or `go install`). Without the directory they are not checked.
- **Required with `.gitleaks.toml`** (git toplevel or working directory, even without `-Full`): `gitleaks`; a missing one exits 1 with an install hint (winget, brew, a release download on Linux) and `-AutoInstall` installs it with winget or brew. Without the file it is optional (`-Full`).
- **Required with an Android project** (git toplevel or working directory, even without `-Full`): `src-tauri/gen/android/`, or a `build.gradle(.kts)` up to depth 3 applying `com.android.application` or `com.android.library`. Needs a JDK 17 or newer and the Android SDK (`ANDROID_HOME`, `ANDROID_SDK_ROOT` or the platform default); with `src-tauri/gen/android/` also the NDK and the four `rustup` Android targets. A missing one exits 1 with an install hint.
- **`-AutoInstall` for Android** (downloads several GB, writes outside the repository): JDK 17 (`winget`, `brew --cask temurin@17`, `sudo apt-get`/`dnf`); the cmdline-tools (`brew --cask android-commandlinetools` on macOS, else the `dl.google.com` zip checked against a pinned SHA-256, a mismatch aborts and leaves the SDK folder unchanged) into `<sdk>/cmdline-tools/latest`; accepts the SDK licenses, then one `sdkmanager` call for the missing `platform-tools`, `platforms;android-<compileSdk of app/build.gradle(.kts), else 36>`, `build-tools;36.0.0` and, with `src-tauri/gen/android/`, `ndk;27.2.12479018`; `rustup target add` for the missing targets. `<sdk>` is the folder of the check, never one inside the repository. It prints the `ANDROID_HOME`, `NDK_HOME` and `JAVA_HOME` lines for the shell profile and never edits a profile; the run still exits 1.
- **`gh`** (never required): its version is always reported; 2.94 or newer is recommended (the short `github-issue` forms for sub-issues and blockers), an older one is noted and the REST calls keep working.
- **Optional** (`-Full`): `gh`, `curl`, `jq`, `yq`, `ast-grep` (without `sgconfig.yml`), `gitleaks` (without `.gitleaks.toml`), Python 3, `pinax` (for `github-quota` and the local issue copy of the deliver loop, with its install line).
- **Machine limits** (opt-in step `-Limits`, writes outside the repository): sets `VITEST_MAX_WORKERS` = max(1, min(floor(cores / 2), floor(RAM in GB / 7.5))) (logical cores, GB = 1024³ bytes; 16 cores with 30 GB give 4, with 64 GB 8), so parallel agent sessions do not exhaust the RAM. It writes only a differing value, a second run changes nothing:
  - Linux: the last `~/.config/environment.d/*.conf` that sets the key (that line only), else a new `~/.config/environment.d/gravionlabs-limits.conf`; plus `systemctl --user set-environment`.
  - macOS: `launchctl setenv` for the running login session only; it writes no file, so the value does not survive a reboot (the step says so): run `-Limits` again after one.
  - Windows: the user environment.
  - It names running GUI processes without the value (Linux: `DISPLAY` or `WAYLAND_DISPLAY` in their environment; macOS: `*.app` processes): they need a restart or a new login.
- **Cargo and Gradle limits** (same step, same `-Check`): merged as text into two files of the home directory, every other key stays, a second run changes nothing:
  - `~/.cargo/config.toml`: `[build] jobs` = max(2, floor(cores / 2)); a missing `[build]` section or file is created.
  - `~/.gradle/gradle.properties`: `org.gradle.workers.max` = the `VITEST_MAX_WORKERS` value above, `org.gradle.daemon.idletimeout` = 900000.
  - `org.gradle.jvmargs` is never written: the user-level file wins over the `gradle.properties` of a project and would silently replace its heap setting.
- **`-Check`** (alone or with `-Limits`): the same comparison, changes nothing, exits 1 when a value differs.

```powershell
pwsh scripts/Check-Prerequisites.ps1 [-Full] [-AutoInstall] [-Limits] [-Check]
```

The script prints each tool with its version or ✗ and installation instructions per platform. `-AutoInstall` uses `winget` (Windows), `brew` (macOS) or `apt-get`/`dnf` (Linux).

## Gotchas

- Must run under PowerShell 7+ (`pwsh`), not `sh`
- `-AutoInstall` may need administrator rights on Windows and needs internet access
- Custom package managers are not supported; install those tools manually
