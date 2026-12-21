# ADR 0031: An opt-in macOS LaunchAgent for check-prerequisites -Limits

- Status: Proposed
- Date: 2026-12-21
- Issues: #1913

## Context

`check-prerequisites -Limits` sets `VITEST_MAX_WORKERS` so that test runs leave the machine usable. On Windows and Linux the value lives in the user environment and survives a reboot. On macOS `launchctl setenv` sets it for the current login session only; after a reboot the limit is gone.

A LaunchAgent would set it at every login. The rule [no background persistence](../../skills/shared/implementation/references/no-background-persistence.md) forbids macOS LaunchAgents unless an ADR accepts the exception, and the `pr-checks / Persistence` job of GravionLabs/ci enforces it. PR #1912 of #1909 failed that check for this reason, so #1909 now uses `launchctl setenv` for the login session only.

## Decision

`check-prerequisites -Limits` may install one macOS LaunchAgent under these conditions:

- **Opt-in.** The script writes the plist only when the user passes an explicit opt-in flag to `-Limits`. `-Limits` alone never installs it.
- **One job, nothing resident.** The agent runs `launchctl setenv VITEST_MAX_WORKERS <n>` once at login and exits. It starts no other command and leaves no process running.
- **Removal.** `-Limits -Remove` deletes the plist and unsets the value (`launchctl unsetenv VITEST_MAX_WORKERS`). A test covers it. This script has no installer or uninstaller, so the command is the removal path that the rule asks of an uninstaller.
- **Scope.** macOS only, and `check-prerequisites` only. Windows and Linux keep their user-environment ways. No other skill, script or app may rely on this ADR.
- **No binary.** The agent is a plist that calls the system `launchctl`; the repository ships no binary for it, so the signed-binaries condition of the rule has nothing to apply to.

### Reference the check accepts

The check reads the added lines of each changed file of the PR (Markdown files are not scanned). A file with a hit (here `LaunchAgents` in the plist path) passes when it contains, in any comment style, the line:

```text
persistence-allowed: docs/adr/0031-an-opt-in-macos-launchagent-for-check-prerequisites-limits.md
```

The pattern is `persistence-allowed:\s*<path>.md`, case-insensitive; the path has no whitespace, quotes or angle brackets. The marker belongs in the file that adds the mechanism (the script of `check-prerequisites`), not only in the PR body. The ADR is read from the base branch of the PR and must already have `Status: Accepted` there: a PR cannot accept its own exception. The PR that adds the mechanism follows this ADR's acceptance.

### Acceptance

The owner accepts this ADR by changing its Status to `Accepted`. Until then the follow-up PBI that builds the LaunchAgent and its tests is blocked, and no agent writes `Accepted`.

## Consequences

- The limit survives a reboot on macOS for users who opt in.
- The persistence check stays strict: it passes only for the file that carries the marker, and only after the ADR is accepted on the base branch.
- The exception is narrow. A new LaunchAgent for another purpose needs its own ADR.
- A user who opts in has a plist outside the repository. Removal is a command they must know; the script's output and docs name it.
- The follow-up PBI adds the flag, the plist writer, `-Remove` and a test of the removal.

## Alternatives

- **`launchctl setenv` only (no LaunchAgent).** No persistence and no ADR needed, and it is what #1909 ships now. The limit is lost at every reboot, so the user runs `-Limits` again after each login. Kept as the default behavior: it remains what `-Limits` does without the opt-in flag.
- **A shell profile line (`~/.zprofile`).** Needs no LaunchAgent, but GUI apps and tools started outside a shell do not see it, and editing a user's profile is more intrusive than one removable plist.
- **Leave the limit to the user.** No code to maintain, but the setting stays undiscovered and unset.
