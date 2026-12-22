# Deliver issues with /deliver

`/deliver <nr>` takes one open PBI or Bug and delivers it as a pull request into the base branch. `deliver-loop` takes ready issues all the way to the merge: a fresh agent session per step, each issue in its own worktree. The reference is in [delivery](../delivery.md), the whole path from an Objective to a release in the [delivery model](../delivery/model.md).

> [!TIP]
> **Prerequisites**
>
> - `gh auth status` works and you can push to the repository.
> - Node 24 or newer: the loop is TypeScript that Node runs directly (type stripping, no build); an older Node fails on the `.mts` file.
> - `claude` is installed and signed in.
> - `git`, `gh` and the verify commands of your `AGENTS.md` are allowed for the agent, otherwise an unattended session stops at a prompt.

## One issue

```text
/deliver 42
/deliver 42 --base main
```

The session reads the issue, branches `<type>/<nr>-<slug>` from `origin/<base>`, implements with tests, runs the verify commands of `AGENTS.md`, opens the pull request with `Closes #42` and ends. It never merges and does not review its own diff: run `/deliver-review 42 --pr <url>` for that, the loop does it by itself ([review](#the-review)). Its last message is a JSON object with `result` `pr`, `question` or `blocked` and a `text`. An unclear criterion is never guessed: it ends as `question`, without a pull request.

An existing branch is continued, and an open pull request is repaired (red check, conflict with the base) instead of recreated.

A conflict in a lockfile is not merged by hand: the session resolves the manifest first (both sides' changes), takes the lockfile of the base (`git checkout --theirs`), regenerates it (`pnpm install`, `npm install`, `cargo update --workspace`, `uv lock`, `go mod tidy`, else the command of `AGENTS.md`), commits the merge and runs the verify commands again.

## The loop

```mermaid
flowchart TD
  S[ready issue] --> A[fresh agent session: /deliver nr]
  A -->|pull request| V[fresh review session: criteria, diff, checklist]
  V -->|changes| A
  V -->|approve| C[wait for the checks]
  C -->|red or conflict| A
  C -->|green| M[merge the approved commit]
  A -->|question, blocked, budget used| X[needs you]
  C -->|red on the base too| X
```

```powershell
deliver-loop M004
deliver-loop 40
deliver-loop 12 15
deliver-loop M004 --dry-run
deliver-loop M004 --watch
```

Install the `deliver-loop` command with `skills-manage` ([launcher](#the-deliver-loop-command)). Without it: `node <skill-dir>/scripts/deliver-loop.mts M004`.

- A number is a PBI, a Bug or a Feature (its open PBIs and Bugs); `M<nnn>` is a milestone, with the open PBIs and Bugs in it and below its open Features. Several at once are allowed.
- An issue starts with a valid ready mark (`planner refine <nr>`), no hold label (`interactive`, `needs-decision`, `decision:<type>`, …), no open `blocked-by` link and no unmet `Requires:` line. Otherwise it waits, and the log says why.
- With [pinax](https://github.com/GravionLabs/pinax) 0.14.0 or newer on `PATH`, the loop selects from its local copy of your repository's issues, which saves API quota. Repositories of the same owner (an upstream named by `Requires:`, for example) are read from it too, and so are those you list in `trustedRepos` of the [machine config](machine-setup.md). Each issue is read from GitHub once more before it starts. Without it, or when it fails, the loop reads with `gh`.
- GitHub is the only state: stop the loop at any time and run the same command again. An issue with an open pull request goes on from it.
- An issue gets at most 5 worker sessions per run, whatever starts them; reviews are not counted.
- A milestone with a legacy title such as `1.3.0`: see [Migrate legacy milestones](release.md#migrate-legacy-milestones).
- The merge method follows the base: a merge commit into the default branch, squash into every other base.

## The review

Every pull request is reviewed in a fresh session on the strong tier, with a short brief the loop builds: the issue's acceptance criteria and out of scope, the scope of its parent Feature, the diff and a checklist, so the reviewer reads no skill file (`/deliver-review` is the same review run by hand). Only a diff over the size limit is cut, and the brief says so; the criteria and the scope never are. After a conflict fix that changed no line of the approved diff, the review checks only the merge of the base. The checklist asks the reviewer to read the repository's rules (`AGENTS.md`, and `docs/STYLEGUIDE.md` for a UI change) where the diff touches them; it carries no review rubric of its own. `approve` counts for exactly the reviewed commit: a later push is reviewed again. `changes` starts a worker session with the verdict. No label or comment approves a pull request, so a restarted loop reviews again.

## Converge on the spec scenarios

With `governance.specMap` in `.agents/config.json` ([ADRs and specs](../usage/governance.md)), the session checks the spec delta of its issue before it opens the pull request. The check covers the `Scenario (added|changed|removed):` criteria of the issue and each scenario that `Get-SpecScenarios.ps1 -Base origin/<base>` reports as added, changed or removed. For each one it checks that the spec file states the scenario, that the code implements it and that a green test of the branch exercises it. A gap becomes work of the same session: the scenario is written into the spec, the test is written or the code is fixed. Then the verify commands run again, the commit is pushed and the check repeats, at most three rounds. A fix round of an open pull request repeats it before its push.

The step ends in one of two ways:

- `converged`: no gap is left. The pull request gets one `converged: <spec file> — <n> scenarios, each with a test` line per spec file under `## Spec`.
- `question`: a gap is left after three rounds, or a scenario needs a decision. No pull request is opened.

## Options

| Option            | Meaning                                                                                        |
| :---------------- | :--------------------------------------------------------------------------------------------- |
| `--base <branch>` | Base branch. Default `deliver.base`, else `release/next` when it exists, else the default one. |
| `--watch`         | Read the selection again every minute until stopped, for new ready work.                       |
| `--dry-run`       | Print the base and each selected issue with `start` or why it waits; start nothing.            |

A flag of an older version (`--milestone`, `--issues`, `--parallel`, …) ends with exit 64 and names its replacement, or says that it is gone.

Exit codes: 0 every selected issue merged, 1 failed (three sessions in a row without a result, or a read), 2 an issue needs you or waits, 64 wrong arguments or settings, 130 stopped.

## Settings

| Where                                                                                                                  | Key            | Meaning                                                                |
| :--------------------------------------------------------------------------------------------------------------------- | :------------- | :--------------------------------------------------------------------- |
| `.agents/config.json` ([project config](../usage/project-config.md#deliver))                                           | `deliver.base` | Base branch when `--base` is not given                                 |
| `.agents/config.json`, `~/.agents/config.json`                                                                         | `models`       | Models, tiers and effort ([models](../usage/project-config.md#models)) |
| [Machine config](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/references/machine-config.md) | `sessions`     | Sessions at once of all loops of the machine, default 4                |

Every other key below `deliver` belonged to the old loop and is ignored.

## What the loop does not merge

- **Without a review.** It merges only the commit its own review approved in this run.
- **With a red check.** A red check starts a worker session; a check that is red on the base too goes to you.
- **The release pull request.** It opens and merges none.

The loop does not stop at protected paths. A repository that wants a person there uses [CODEOWNERS](#workflow-changes).

## The session token

Sessions use your `gh` login, and so do the loop's writes (labels, comments, merges).

With a GitHub App set up, the loop reads the repository with an installation token of the app, so its polling spends the app's quota instead of yours. Set `DELIVER_APP_ID` and `DELIVER_APP_KEY_FILE` (or `DELIVER_APP_KEY_COMMAND`, a command that prints the private key), or put `"app": { "appId": …, "keyFile": "~/…" }` into the machine config. The token is limited to the repository and to read permissions of what the installation grants. A route the app may not read (for example check runs without `Checks: read`) is read with your login. Without the app, or when no token can be minted, the run reads with your login and says so in its first line. The summary shows the calls per token.

The variables that mint a token of a GitHub App (`DELIVER_APP_*`) are removed from the environment of a session.

## Workflow changes

A workflow runs with the secrets of the repository and its `GITHUB_TOKEN`. A loop repository guards these files on GitHub. Commit `.github/CODEOWNERS` with your login (`gh api user -q .login`):

```text
/.github/workflows/ @<owner>
/.github/actions/ @<owner>
/.github/CODEOWNERS @<owner>
```

Then switch on "Require review from Code Owners" for `main`. With a ruleset (find its id with `gh api repos/<owner>/<repo>/rulesets`):

```sh
gh api repos/<owner>/<repo>/rulesets/<id> \
  | jq '{name, target, enforcement, conditions, bypass_actors, rules: (.rules | map(if .type == "pull_request" then .parameters.require_code_owner_review = true else . end))}' \
  | gh api -X PUT repos/<owner>/<repo>/rulesets/<id> --input -
```

With classic branch protection:

```sh
gh api -X PATCH repos/<owner>/<repo>/branches/main/protection/required_pull_request_reviews -F require_code_owner_reviews=true
```

An actor that may bypass the ruleset (for example the admin role with `always`) also bypasses the code-owner review: the loop merges with your login.

## The deliver-loop command

`skills-manage` writes a launcher file instead of a shell function:

```powershell
pwsh <skill-dir>/scripts/Install-LoopShim.ps1 -DryRun
pwsh <skill-dir>/scripts/Install-LoopShim.ps1
```

- macOS and Linux: `~/.local/bin/deliver-loop` (executable).
- Windows: `%USERPROFILE%\.local\bin\deliver-loop.cmd` and `deliver-loop.ps1`.

The launcher finds the installed `deliver` skill (project first, then your home) and runs `node <skill-dir>/scripts/deliver-loop.mts` with the arguments it gets, from the repository root. The installer removes the old `# >>> deliver-loop >>>` block from `~/.zshrc`, `~/.bashrc` and the PowerShell profiles, because a function of the same name hides the file. `-DryRun` lists the profiles that would change (`action: removed`); `-SkipProfiles` writes the launcher and leaves every profile as it is. `/skills-manage` runs the dry run first and asks for the profile change separately from the launcher. The installer reports when `.local/bin` is not in `PATH` and says how to add it; it never changes `PATH`. A second run changes nothing.

## Stage labels

The loop writes one label, `agent:handover`, on an issue that needs you, with one comment that gives the reason (`<!-- deliver-handover: <date> -->`). The next run starts the issue again and removes the label.

## Progress events

The loop writes [agent-events](https://github.com/GravionLabs/agent-events) (profile `deliver@3`) to `<run>.jsonl` in one directory per user (`$XDG_STATE_HOME/agent-events/`, else `~/.local/state/agent-events/`; `AGENT_EVENTS_DIR` overrides). Its console output and session logs are in `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/`. Displays such as [herdr](herdr.md) and [poimen](https://gravionlabs.github.io/poimen/guide/runs) read the events.

## Troubleshooting

An issue that needs you, or a red check: [troubleshooting](../reference/troubleshooting.md).
