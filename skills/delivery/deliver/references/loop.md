# Loop

The command deliver-loop (the launcher of `skills-manage`, or `node <skill-dir>/scripts/deliver-loop.mts`) delivers ready issues from `ready` to merged, one worktree and one agent session at a time per issue ([ADR 0029](https://github.com/GravionLabs/skills/blob/main/docs/adr/0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)). The code is `scripts/loop/`; `main.mts` is the command line.

## Command line

```powershell
deliver-loop <issue|feature|milestone>... [--base <branch>] [--watch] [--dry-run]
```

- `<nr>`: a PBI or a Bug, or a Feature (its open PBIs and Bugs). `M<nnn>`: a milestone, its own open PBIs and Bugs and those below its open Features. Several at once: `deliver-loop M004 12 15`.
- `--base`: the base branch. Without it: `deliver.base` of `.agents/config.json`, `release/next` when it exists, the default branch.
- `--watch`: reads the selection again every minute until stopped, for new ready work. Without it the run ends when nothing runs and nothing can start.
- `--dry-run`: prints the base and each selected issue with `start`, `start stacked on #<P>` or why it waits; starts nothing.

Why an issue waits: `deliver-loop <target> --dry-run`.

## States

`ready -> working -> reviewing -> merging -> merged`, from each `needs you`. GitHub is the only state: a start or a restart reads the issue and its pull request, never an earlier run.

## Settings

`.agents/config.json`:

- `deliver.base`: the base branch when `--base` is not given.
- `models`: models, tiers and effort (`resolve-model.mts`). Print a model: `node scripts/resolve-model.mts <role> --json`.

Machine config `$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows), read by `scripts/machine-config.mts`:

- `sessions`: the sessions at once of every loop of the machine, default 4.
- `trustedRepos`: an array of `owner/name` or `owner/*` (case-insensitive) that the loop reads through pinax besides the repositories of the run's owner. Machine config only: a repository cannot make itself trusted.
- `app`: a GitHub App for the reads of the run's repository: `appId`, and `keyFile` or `keyCommand`. `DELIVER_APP_ID`, `DELIVER_APP_KEY_FILE` and `DELIVER_APP_KEY_COMMAND` come first.

A slot (lock file in `$XDG_STATE_HOME/agent-events/slots`) is held only while a session runs, never while an issue waits for checks or its merge. Merges into the base happen one at a time.

Sessions and every other GitHub call use your `gh` login.

## Ends

| Exit | Meaning                                                     |
| :--- | :---------------------------------------------------------- |
| 0    | every selected issue merged                                 |
| 1    | failed: three sessions in a row without a result, or a read |
| 2    | an issue needs you or waits                                 |
| 64   | wrong arguments or config                                   |
| 130  | stopped (Ctrl-C, SIGTERM): sessions and slots are ended     |

- Needs you: the label `agent:handover` and one comment of the day on the issue (`<!-- deliver-handover: <date> -->`) with the reason. The issue is not started again in this run; the next run starts it again and removes the label.
- The last lines list merged, needs you with its reason and waiting with its blocker.

## Output

Run folder `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/` (`DELIVER_STATE_DIR`): `loop.log` and the session logs.
