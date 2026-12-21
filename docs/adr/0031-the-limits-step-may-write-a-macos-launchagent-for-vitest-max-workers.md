# ADR 0031: The limits step may write a macOS LaunchAgent for VITEST_MAX_WORKERS

- Status: Proposed
- Date: 2026-12-21
- Issues: #1915

## Context

`check-prerequisites -Limits` (#1909) sets `VITEST_MAX_WORKERS` from the cores and RAM of the machine, so parallel agent sessions do not exhaust the RAM. On Linux and Windows the value is persistent (`environment.d`, user environment). On macOS `launchctl setenv` lasts only until the next reboot, and macOS has no persistent per-user environment file that GUI processes read.

`implementation/references/no-background-persistence.md` forbids LaunchAgents. Its exception needs an accepted ADR, the owner's approval, opt-in, removal and a test. The persistence check of GravionLabs/ci fails a PR that writes one without a `persistence-allowed:` marker pointing to an ADR accepted on the base branch.

## Decision

`-Limits` may write exactly one LaunchAgent on macOS: `~/Library/LaunchAgents/com.gravionlabs.limits.plist`.

- It runs once at login, calls `launchctl setenv VITEST_MAX_WORKERS <value>` and exits. No process stays resident, nothing repeats, no binary other than `launchctl` runs.
- Opt-in: only the explicit `-Limits` switch writes it. No other mode, no installer and no default run does.
- Removal: `Check-Prerequisites.ps1 -Limits -Remove` deletes the plist and runs `launchctl unsetenv`. A test covers install, second run without change and removal.
- The files that write it carry `persistence-allowed: docs/adr/0031-the-limits-step-may-write-a-macos-launchagent-for-vitest-max-workers.md`.
- There are no signed binaries: the skill ships a script, not a binary.

The exception covers this one plist. Any other LaunchAgent, cron entry, systemd unit or scheduled task still needs its own ADR.

## Consequences

- The limit survives a reboot on macOS, like on Linux and Windows.
- The repository writes one background mechanism on the user's machine, only on request, and removes it on request.
- The persistence check passes for the marked files only; it keeps failing for anything else.
- The owner must accept this ADR on `release/next` before the pull request of #1909 can pass the check.

## Alternatives

- `launchctl setenv` only: no persistence rule is touched, but the value is lost at every reboot and the limit silently disappears.
- A line in a shell profile (`~/.zprofile`): persists for terminals only, not for GUI-started agents, and edits a file the user owns.
- A global exception in GravionLabs/ci: weakens the rule for every repository.
