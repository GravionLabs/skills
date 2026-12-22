# Machine limits (`-Limits`, `-Persist`, `-Remove`, `-Check`)

What the opt-in step `-Limits` of `Check-Prerequisites.ps1` writes, all of it outside the repository.

- **Machine limits** (opt-in step `-Limits`, writes outside the repository): sets `VITEST_MAX_WORKERS` = max(1, min(floor(cores / 2), floor(RAM in GB / 7.5))) (logical cores, GB = 1024³ bytes; 16 cores with 30 GB give 4, with 64 GB 8), so parallel agent sessions do not exhaust the RAM. It writes only a differing value, a second run changes nothing:
  - Linux: the last `~/.config/environment.d/*.conf` that sets the key (that line only), else a new `~/.config/environment.d/gravionlabs-limits.conf`; plus `systemctl --user set-environment`.
  - macOS: `launchctl setenv` for the running login session only; it writes no file, so the value does not survive a reboot (the step says so): run `-Limits` again after one, or opt in to `-Persist`.
  - Windows: the user environment.
  - It names running GUI processes without the value (Linux: `DISPLAY` or `WAYLAND_DISPLAY` in their environment; macOS: `*.app` processes): they need a restart or a new login.
- **Cargo and Gradle limits** (same step, same `-Check`): merged as text into two files of the home directory, every other key stays, a second run changes nothing:
  - `~/.cargo/config.toml`: `[build] jobs` = max(2, floor(cores / 2)); a missing `[build]` section or file is created.
  - `~/.gradle/gradle.properties`: `org.gradle.workers.max` = the `VITEST_MAX_WORKERS` value above, `org.gradle.daemon.idletimeout` = 900000.
  - `org.gradle.jvmargs` is never written: the user-level file wins over the `gradle.properties` of a project and would silently replace its heap setting.
- **`-Limits -Persist`** (macOS only, only when the user asks for it): also writes `~/Library/LaunchAgents/com.gravionlabs.check-prerequisites.limits.plist`, which runs `launchctl setenv VITEST_MAX_WORKERS <n>` once at each login and nothing else ([ADR 0031](https://github.com/GravionLabs/skills/blob/main/docs/adr/0031-an-opt-in-macos-launchagent-for-check-prerequisites-limits.md)). `-Limits` alone never writes or updates it. Linux and Windows ignore `-Persist` with a message: their value survives a reboot.
- **`-Limits -Remove`** (macOS only): deletes that plist, runs `launchctl bootout` for it and unsets `VITEST_MAX_WORKERS`; it writes no limit and leaves the Cargo and Gradle files.
- **`-Check`** (alone or with `-Limits`): the same comparison, changes nothing, exits 1 when a value differs. On macOS it also reports the LaunchAgent: not installed (no difference), current or stale (exit 1; `-Limits -Persist` updates it).
