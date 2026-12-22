# Migrating from the PowerShell loop

`deliver-loop` used to be `Invoke-DeliverLoop.ps1` with the old `deliver` skill. Since [#693](https://github.com/GravionLabs/skills/issues/693) the `deliver` skill delivers one issue and `scripts/deliver-loop.mts` is the loop (Node 24 or newer, no build). The old skill, the PowerShell loop and the Objective mode are kept on the branch `archive/deliver-v1`.

## Steps

1. Update the skills: `/skills-manage update`.
2. Make sure `node --version` prints 24 or newer.
3. Run `pwsh <skill-dir>/scripts/Install-LoopShim.ps1` of `skills-manage`. It writes the launcher file and removes the old shell function (`-DryRun` shows the profiles first, `-SkipProfiles` leaves them unchanged; [the command](deliver.md#the-deliver-loop-command)). Open a new terminal.
4. Replace the parameters below in your scripts and aliases.

## Parameters that changed

| PowerShell loop                    | `deliver-loop`                                                        |
| :--------------------------------- | :-------------------------------------------------------------------- |
| `-Milestone M004`                  | `M004`                                                                |
| `-Target 12,15`                    | `12 15`                                                               |
| `-Max 5`                           | none                                                                  |
| `-Model <name>`                    | `models` in `.agents/config.json`                                     |
| `-Harness copilot`                 | none                                                                  |
| `-DryRun`                          | `--dry-run`                                                           |
| none (the base was `release/next`) | `--base <branch>`, or `deliver.base` in `.agents/config.json`         |
| `deliver.sessionTimeoutMinutes`    | none                                                                  |
| `DELIVER_MIN_<X>`                  | `DELIVER_<X>`; the old names work for one more release with a warning |

Flags use two dashes and lower case.

## What is gone

- **Objective mode** (`-Objective`, `takeover`, `release`): gone. Run one `deliver-loop --watch` per repository; a `Requires:` line holds an issue until its upstream is released.
- **Claims.** The loop does not assign issues or read assignees. Run one loop per repository at a time.
- **Preflight.** `Test-DeliverPreflight.ps1` and its fixes are gone. `deliver-loop --dry-run` shows the base and, per selected issue, whether it starts or why it waits.
- **Control session, `--inline`, `--unattended`, `deliver.loopThreshold`.** `/deliver <nr>` delivers one issue and never merges; the loop is `deliver-loop`.
- **Release review, RC test gate and `refine`, `stop`, `-LogPane`, the herdr workspace.** The release pull request is opened without a release review. Run `code-review` on it if you want one.
- **`deliver.roles`, `deliver.sessionTimeoutMinutes`, `deliver.loopThreshold`.** Ignored. Of the `deliver` settings the loop reads `base` only; sessions at once are `sessions` of the machine config ([settings](deliver.md#settings)).

## What is new

The loop merges the pull request itself: the commit its own review approved, once its checks are green. It starts only issues with a valid ready mark. It does not stop at protected paths (a repository that wants a person there uses CODEOWNERS), and its sessions use your `gh` login: see [deliver issues](deliver.md#what-the-loop-does-not-merge).

## Stay on the old loop

Install the skills from the branch: `npx skills add GravionLabs/skills#archive/deliver-v1 --skill deliver`. It receives no fixes.
