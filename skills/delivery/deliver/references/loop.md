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
- An old flag (`--milestone`, `--issues`, `--parallel`, …) ends with exit 64 and names its replacement or says that it is gone.

An issue starts with a valid ready mark, no hold label (`interactive`, `needs-decision`, `decision:<type>`, …), no open `blocked-by` and no unmet `Requires:`. Otherwise it waits, with its reason in the log and the summary. It also waits (`touches the files of #<r>`) while an issue that runs has a `Touches:` line sharing a path with its own (equal, or a directory above the other), until that one is approved ([stacking](https://github.com/GravionLabs/skills/blob/main/docs/adr/0030-the-loop-stacks-an-overlapping-issue-on-an-approved-predecessor-s-branch.md)), merged or ended; an issue without the line is not held by this. Shared docs files do not count: a Markdown file below `docs/` (not `docs/adr/`) and a `CHANGELOG.md` overlap nothing, a conflict in one is merged by the conflict worker.

## States

`ready -> working -> reviewing -> merging -> merged`, from each `needs you`. GitHub is the only state: a start or a restart reads the issue and its pull request, never an earlier run.

| Transition           | When                                                                  |
| :------------------- | :-------------------------------------------------------------------- |
| ready -> working     | it may start and a session slot is free                               |
| working -> reviewing | the pull request is open                                              |
| reviewing -> working | the review asks for changes (the worker gets the verdict)             |
| reviewing -> merging | approved, for exactly the reviewed commit                             |
| merging -> working   | a check is red (log tail) or the branch conflicts with the base       |
| merging -> reviewing | a new commit after the approval                                       |
| merging -> merged    | GitHub's auto-merge, or the loop when the checks are green            |
| any -> needs you     | budget used, a question of the worker, red on the base too, see below |

- Budget: 5 worker sessions per issue and run; the first three on the tier of the issue, then `strong`. Every review runs on `strong`.
- Needs you also: a pull request a person closed, no merge 60 minutes after the last change, worktree work that a checkout would lose, an error.

## Settings

| Where                               | Key            | Default | Meaning                                         |
| :---------------------------------- | :------------- | :------ | :---------------------------------------------- |
| `.agents/config.json`               | `deliver.base` |         | base branch when `--base` is not given          |
| `.agents/config.json`               | `models`       |         | models, tiers, effort (`resolve-model.mts`)     |
| [machine config](machine-config.md) | `sessions`     | 4       | sessions at once of every loop of the machine   |
| [machine config](machine-config.md) | `trustedRepos` |         | repositories of other owners read through pinax |

Every other key below `deliver` belongs to the old loop and is ignored without a warning. `sessions` is read as its old name `machineSessions` too. A slot (lock file in `$XDG_STATE_HOME/agent-events/slots`) is held only while a session runs, never while an issue waits for checks or its merge. Merges into the base happen one at a time.

Sessions and GitHub calls use your `gh` login. Print a model: `node scripts/resolve-model.mts <role> --json`.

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
- Rate limit: reads and writes wait for the reset and the line names the quota (`X-RateLimit-Resource`); a refused write is then sent again. 5xx or network error: reads are repeated, writes never.

## Output

Run folder `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/` (`DELIVER_STATE_DIR`): `loop.log` and the session logs.
