# Deliver issues with /deliver

`/deliver <nr>` takes one open PBI or Bug and delivers it as a pull request into the base branch (`release/next` for a milestone, else the default branch). The `deliver-loop` runs it for a whole milestone or a list of issues: a fresh agent session per issue, each in its own worktree, and it merges the pull request once every required check passed. The reference is in [delivery](../delivery.md), the whole path from an Objective to a release in the [delivery model](../delivery/model.md); coming from the PowerShell loop: [migrating](migrate-powershell-loop.md).

> [!TIP]
> **Prerequisites**
>
> - `gh auth status` works and you can push to the repository.
> - Node 24 or newer: the loop is TypeScript that Node runs directly (type stripping, no build); an older Node fails on the `.mts` file.
> - A GitHub ruleset on the base branch with required checks. The loop refuses a base without them.
> - The agent CLI of the harness (`claude`, or `copilot`) is installed and signed in.
> - `git`, `gh` and the verify commands of your `AGENTS.md` are allowed for the agent, otherwise an unattended session stops at a prompt.

## One issue

```text
/deliver 42
/deliver 42 --base main
```

The session reads the issue, branches `<type>/<nr>-<slug>` from `origin/<base>`, implements with tests, runs the verify commands of `AGENTS.md`, opens the pull request with `Closes #42` and ends. It never merges and does not review its own diff: run `/deliver-review 42 --pr <url>` for that, the loop does it by itself ([review](#the-review)). Its last line is `result: pr <url>`, `result: needs-decision` or `result: blocked <reason>`. An unclear criterion is never guessed: the session comments on the issue, adds `needs-decision` and ends without a pull request.

An existing branch is continued, and an open pull request is repaired (red check, conflict with the base) instead of recreated.

A conflict in a lockfile is not merged by hand: the session resolves the manifest first (both sides' changes), takes the lockfile of the base (`git checkout --theirs`), regenerates it (`pnpm install`, `npm install`, `cargo update --workspace`, `uv lock`, `go mod tidy`, else the command of `AGENTS.md`), commits the merge and runs the verify commands again.

## The loop

```mermaid
flowchart TD
  S[next ready issue] --> W[worktree at origin/base]
  W --> A[fresh agent session: /deliver nr]
  A -->|pull request| V[fresh review session: /deliver-review nr]
  V -->|changes, at most 2 fix rounds| A
  V -->|approve| C[wait for required checks]
  C -->|green| M[squash merge, merge commit into main]
  C -->|red| X[set aside]
  M -->|more issues| S
  C -->|protected paths or risk| H[hand-over, a person merges]
  M -->|milestone done| T[retro session]
  T --> R[release pull request into main, a person merges]
```

```powershell
deliver-loop --milestone M004
deliver-loop --feature 40
deliver-loop --issues 12,15 --max 3
deliver-loop --milestone M004 --dry-run
```

Install the `deliver-loop` command with `skills-manage` ([launcher](#the-deliver-loop-command)). Without it: `node <skill-dir>/scripts/deliver-loop.mts --milestone M004`.

The loop reads the state from the tracker before every issue and remembers only what it set aside, so it can be stopped and started again. It orders the issues by their blocked-by links, skips those with `needs-decision`, `needs-refinement` or an open blocker, and merges one pull request before the next issue starts. The merge method follows the base: a merge commit when the base is the default branch (its ruleset allows only merge commits, so the Conventional Commits stay visible to GitVersion and git-cliff), squash for every other base. `--dry-run` prints the order, the required checks and the session token source and starts nothing.

A blocker in another repository holds an issue until the release of the blocker's Feature is tagged, also after the blocker is closed (`upstream <owner>/<repo>#<n> not released`).

`--milestone` works the open PBIs and Bugs in the milestone and the open ones below its open Features (sub-issues of the same repository, each once, by number; [ADR 0010](https://github.com/GravionLabs/skills/blob/main/docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md)). `--feature <nr>` works the open PBIs and Bugs below one Feature, into `release/next`, without retro and release pull request. An issue added to the selection during the run is picked up, and `--dry-run` names the Feature of each issue.

Name the milestone `M<nnn>` (`M004`): the lookup finds the open `M004` and, after `/github-milestone close M004` renamed it, `M004 (0.2.0)`. A legacy title such as `1.3.0` works as before; to move a repository to `M<nnn>` see [Migrate legacy milestones](release.md#migrate-legacy-milestones).

With `--milestone`, once no PBI or Bug of the milestone is open (none set aside or waiting), the loop opens the release pull request from the base into the default branch and prints its URL. It never merges it. An open `release-test` issue is never started: it is listed as needs you. An open pull request into the base that is not of the milestone is listed there too, to merge, close or retarget first. A missing `release/next` (the release merge deletes it) is cut from the default branch.

With the retro switched on (`deliver.retro.enabled: true`; off by default) the loop runs the [retro](learn-from-runs.md#after-a-milestone) of the milestone in a session of its own and links its comment in the pull request body (`Retro: <url>`). A failed or timed-out retro is reported as `retro failed` and never blocks the release. `--no-retro` or `deliver.retro.enabled: false` turns it off.

## The review

The loop delivers each issue with the same leaf flow in every mode, `--objective` included; `--issues <nr>` delivers one issue with a review and a merge. It starts every open pull request with a review, whatever its label. After the implementer session the loop starts `/deliver-review` in a fresh worktree at the head of the pull request, by default on the same harness with the model of the role `review`, by default picked [by the risk of the pull request](../usage/project-config.md#models). An issue with a parent Feature gets its title, Scope and Acceptance Criteria as context (`--feature-file`), and a UI change is held to the review rubric of `docs/STYLEGUIDE.md`. The verdict `approve` lets the checks and the guard of the merged commit follow, and the loop merges only the reviewed commit; a later push hands the pull request over (`pushed after the review`). On `changes` the implementer runs again with the verdict file, at most 2 fix rounds; a further `changes` sets the issue aside as `needs-decision: …` with the findings. A missing or invalid verdict, or a failed review session that left a verdict file, is retried once, then the issue is set aside (`review failed: …`); a session that fails without one is a harness failure. A merge conflict gets a fix round and a new review; a pull request with a red check is set aside without a repair session. A pull request on protected paths is handed over to you without a review session. `results.jsonl` lists the rounds (`reviews`), the agent-events one step per round.

## Converge on the spec scenarios

With `governance.specMap` in `.agents/config.json` ([ADRs and specs](../usage/governance.md)), the session checks the spec delta of its issue before it opens the pull request. The check covers the `Scenario (added|changed|removed):` criteria of the issue and each scenario that `Get-SpecScenarios.ps1 -Base origin/<base>` reports as added, changed or removed. For each one it checks that the spec file states the scenario, that the code implements it and that a green test of the branch exercises it. A gap becomes work of the same session: the scenario is written into the spec, the test is written or the code is fixed. Then the verify commands run again, the commit is pushed and the check repeats, at most three rounds. A fix round of an open pull request repeats it before its push.

The step ends in one of two ways:

- `converged`: no gap is left. The pull request gets one `converged: <spec file> — <n> scenarios, each with a test` line per spec file under `## Spec`.
- `needs-decision`: a gap is left after the third round, a scenario criterion contradicts the spec, or a gap needs work outside the issue. The session comments the reason on the issue, adds the label `needs-decision` and opens no pull request.

An issue without scenario criteria runs the script only on the spec files its branch changed; a failing script is a gap, and the pull request gets the notes without a `converged:` line. Without `governance.specMap` the step is skipped.

## Options

| Option                              | Meaning                                                                                                              |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| `--milestone <M>`                   | The open PBIs and Bugs in a milestone and below its Features. One of these three, exactly.                           |
| `--feature <nr>`                    | The open PBIs and Bugs below a Feature.                                                                              |
| `--issues <nr,…>`                   | These issues.                                                                                                        |
| `--objective [<owner>/<repo>#<nr>]` | An Objective. Without a value: the current Objective (see below).                                                    |
| `--base <branch>`                   | Base branch. Default `deliver.base`, else `release/next` with `--milestone` or `--feature`, else the default branch. |
| `--harness <name>`                  | `claude` (default) or `copilot`.                                                                                     |
| `--model <name>`                    | Ends the run with exit 64: set `models` instead.                                                                     |
| `--review-model <name>`             | Ends the run with exit 64: set `deliver.review.model` instead.                                                       |
| `--review-harness <name>`           | `claude` or `copilot` for the review. Default: the implementer's harness.                                            |
| `--no-retro`                        | No retro session after the milestone.                                                                                |
| `--max <n>`                         | Stops after `n` issues.                                                                                              |
| `--parallel <n>`                    | Role sessions at once per repository. Default `deliver.parallel`, else 3 (`1`: one issue after the other).           |
| `--max-sessions <n>`                | Cap across the repositories of an Objective run. Default `deliver.maxSessions`, else 3.                              |
| `--session-minutes <n>`             | Longest session. Default 90.                                                                                         |
| `--merge-minutes <n>`               | How long it waits for the checks of the base, and for a pull request in its merge queue. Default 30.                 |
| `--handover-minutes <n>`            | How long it waits for handed-over pull requests to be merged. Default 120; `0` ends the run at once.                 |
| `--wait-minutes <n>`                | How long it waits for blockers of open leaves to close. Default 120; `0` ends the run at once.                       |
| `--dry-run`                         | Print the plan, start nothing.                                                                                       |
| `--ignore-blockers`                 | Start work despite open `blocked-by` links, unmet `Requires:` lines and blocking Objectives; warns about each.       |
| `--allow-no-required-checks`        | Deliver into a base without required checks.                                                                         |
| `--trust-authors`                   | Also deliver issues of authors without write access.                                                                 |

Exit codes: 0 everything done or `--max` reached, 2 open issues remain and none is ready, or the base stayed red (see below), 3 the base is missing or has no required checks, or only handed-over pull requests remain, 5 the harness failed four times in a row, 64 wrong arguments or settings, 130 stopped with Ctrl+C. Colored progress goes to the terminal (`NO_COLOR` turns it off) and to `<git-common-dir>/deliver/loop.log`; to stop from another terminal create the file `stop` in the run folder `<git-common-dir>/deliver/<run>/`.

## Settings

Optional, under `deliver` in `.agents/config.json` ([project config](../usage/project-config.md#deliver)); the flag of the same name wins.

| Key               | Default                                                                                                        |
| :---------------- | :------------------------------------------------------------------------------------------------------------- |
| `base`            | `release/next` with `--milestone`, else the default branch                                                     |
| `tracker`         | `github` (`scripts/tracker/<name>.mts`)                                                                        |
| `harness`         | `claude`; a name only, a repository cannot set a command                                                       |
| `review`          | `{ "model", "harness", "effort" }` of the review session                                                       |
| `retro`           | `{ "enabled", "model" }` of the retro session after a milestone                                                |
| `handoverMinutes` | `120`: how long the loop waits for handed-over pull requests                                                   |
| `waitMinutes`     | `120`: how long the loop waits for blockers of open leaves to close                                            |
| `parallel`        | role sessions at once per repository (`--parallel`, default 3; `1`: one after the other); merges one at a time |
| `maxSessions`     | `3`: sessions of an Objective run across repositories (`--max-sessions`)                                       |
| `protectedPaths`  | `.github/`, `.agents/`, `.claude/` and the package manifests                                                   |

The top-level key [`models`](../usage/project-config.md#models) maps roles to models for `scripts/resolve-model.mts`; the loop picks the model of every session with it (the implementer by the `Tier:` line of the issue).

Other keys (`roles`, `loopThreshold`, `sessionTimeoutMinutes`) are ignored with one warning line. `DELIVER_MIN_<X>` variables are read as `DELIVER_<X>` for one more release, with a warning.

## What the loop refuses

These are the gates of the loop; with the publish gate of the release they are listed in the [delivery model](../delivery/model.md#gates).

- **A red base.** Before every issue the loop reads the checks of the head of the base branch. Red: it reruns the failed jobs once and waits (`release/next: green after rerun (flake)`). Still red: it files `[Bug] fix: release/next is red (<checks>)` without a milestone, with the failed checks and their run URLs, reuses an open Bug with the marker `<!-- deliver-base-red -->`, and delivers it first. With `deliver.requireReady` this Bug is the one issue that starts without a ready mark: only the Bug the run filed or reused, not any issue with the marker; its pull request is merged after the review and green checks, a protected path still goes to you ([ADR 0025](https://github.com/GravionLabs/skills/blob/main/docs/adr/0025-the-bug-of-a-red-base-is-delivered-without-a-ready-mark.md)). Green after its merge, the run goes on. A Bug that is set aside, or a base that is red again after the repair, ends the run `blocked` with exit 2; the last lines name the failed checks and the Bug URL, and no further issue starts. At most 2 repairs per run. A failing tracker call is no verdict: the issue starts.
- **An Objective with an open blocking Objective.** `--objective <ref>` starts nothing (no session, no run folder), names the blockers (`<owner>/<repo>#<nr>`) and exits 64; only blockers that are Objectives and open count, those of Features and leaves stay with the plan. `--ignore-blockers` runs it with a warning line (and also starts items despite their `blocked-by` links and `Requires:` lines, warning about each; hold labels and the ready mark still hold); `--dry-run` prints the blockers and the plan without the flag.
- **A base without required checks.** Nothing would guard the merge. Add a ruleset with required checks, set `deliver.noChecks: true` for a repository without CI, or pass `--allow-no-required-checks`. Exit 3. Required checks that cannot be read (network, server error, rate limit) end the run with the reason, exit 3 too.
- **Issues of authors without write access.** Anyone can open an issue, and its text becomes the task of an agent. Write access is the permission `write` or `admin` GitHub reports for the author, not the association: a member or collaborator with read or triage access has none. Such an issue is listed as waiting (`author has no write access`, or `author permission could not be read`); `--trust-authors` delivers it.
- **Pull requests that change protected paths.** The loop does not merge a pull request that touches `.github/`, `.agents/`, `.claude/` or a package manifest (a workflow or an agent setting would let a change run with more rights). It says why and leaves the merge to you. `deliver.protectedPaths` replaces the list; `deliver.mergeProtected: true` turns the hand-over off, so the loop merges these pull requests after the review and green checks too (ADR 0026). A `package.json` whose file at the merge base and at the merged commit differs only in the values of `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies` is no hit (key order does not count; the list is fixed, a repository cannot widen it); any other key, an added, deleted or renamed file, invalid JSON or a failed read is, and the reason names the keys (`package.json: scripts`). A `Cargo.toml` that differs only in dependency entries is no hit either: entries of `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]`, their `[target.<cfg>.…]` forms and `[workspace.dependencies]`, added, removed or changed (`name = "1"`, an inline table or `[dependencies.name]`), but not an entry with `path`, `git` or `registry`; any other difference, an added, deleted or renamed file or a file the strict parser (`scripts/cargo-toml.mts`) does not understand is a hit, and the reason names the part (`Cargo.toml: patch`). A `pnpm-workspace.yaml` that differs only in catalog entries is no hit either: entries of `catalog` and of every named catalog under `catalogs`, added, removed or changed, as long as the version is a plain semver range or `workspace:` (not `link:`, `file:`, `git+`, a URL or an alias); any other difference (`packages`, `onlyBuiltDependencies`, `minimumReleaseAge`, `minimumReleaseAgeExclude`, `overrides`, a new top-level key, …), an added, deleted or renamed file or a file the strict parser (`scripts/pnpm-workspace.mts`) does not understand is a hit, and the reason names the part (`pnpm-workspace.yaml: onlyBuiltDependencies`). A `pyproject.toml` that differs only in requirement lists is no hit either: items of `project.dependencies`, of each list under `project.optional-dependencies`, of each group under `[dependency-groups]` and of `tool.uv.dev-dependencies`, added, removed or changed, as plain PEP 508 strings (not a direct reference: `name @ <url>`, `git+`, a path); `tool.uv.sources`, `tool.uv.index`, `tool.poetry.source` and any other difference (`build-system`, `project.scripts`, `requires-python`, every other `[tool.*]`), an added, deleted or renamed file or a file the strict parser (`scripts/pyproject-toml.mts`) does not understand (`[[array tables]]`, multi-line strings) is a hit, and the reason names the part (`pyproject.toml: build-system`). A `go.mod` that differs only in `require` lines is no hit either: lines of `require` (single line and block, with or without `// indirect`), added, removed or changed; any other difference (`replace`, `toolchain`, `go`, `exclude`, `retract`, `tool`, `godebug`, the `module` line, a new directive), an added, deleted or renamed file or a file the strict parser (`scripts/go-mod.mts`) does not understand (quotes, backticks) is a hit, and the reason names the directive (`go.mod: replace`); `go.sum` stays unprotected. A `Directory.Packages.props` that differs only in `PackageVersion` items is no hit either: `<PackageVersion Include="<id>" Version="<version>" />` on one line in an existing `<ItemGroup>` (no attribute but `Label`) of `<Project>`, added, removed or changed; any other difference (`PropertyGroup` content, `GlobalPackageReference`, `Import`, `Target`, a `Condition`, a `VersionOverride`, an item with more attributes, a new `ItemGroup`), an added, deleted or renamed file or a file the strict parser (`scripts/directory-packages-props.mts`) does not understand (an item over several lines, CDATA, a comment that holds markup) is a hit, and the reason names the part (`Directory.Packages.props: GlobalPackageReference`).
- **Pull requests without a risk level.** The pull request states its risk level (`low`, `medium`, `high`) in `## Risk`; the `## Risk` of the issue is the floor, a lower level is never taken. The level hands nothing over: you accepted the risk when you set `ready` ([ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)); it sets the review tier, and a level above the issue's adds the label `risk-raised`. A pull request that changes `.github/workflows/`, `.github/actions/` or a `CODEOWNERS` file is `high` whatever it states ([workflow changes](#workflow-changes)). Without the section or a known word the loop hands the pull request to you (`no risk level in ## Risk of the pull request, merge it yourself`), waits for your merge as for a protected path and goes on with independent issues.
- **A handed-over pull request with a conflict.** A pull request the loop hands over (protected paths, risk) must be mergeable by you. When its gate says `conflict`, the loop runs one repair session first (`/deliver <nr>` continues the pull request and merges the base into it): before any other session for an earlier pull request, and before the run ends for every pull request handed over in this run. At most one session per pull request and run, counted as a fix round (none once both are used); two open pull requests of one issue get none. The loop never merges it. The log and `results.jsonl` say `conflict repaired, …` or `conflict not repaired: …`, and the pull request is handed over as before.
- **A merge before the checks have reported.** The loop merges only when every required check has reported and passed, with your own login.

## The session token

The agent session runs with a token of its own instead of your login, so it can push its branch and open the pull request but nothing more. How to create and check the app: [Set up a machine for the loop](machine-setup.md#github-app-for-the-sessions).

- **Harness failure and session timeout.** A session that exits ≠ 0 without opening a pull request and was not ended by the session timeout is a harness failure. The loop waits 5, 15 and 60 minutes before the retry (a fresh session for the same issue); a successful session resets the count. The fourth failure in a row, counted across issues, ends the run `failed` with exit 5, and the last line names the count and the last exit code. A session that runs into `--session-minutes` (default 90) gets one more session; a second timeout of the same step (implement, a fix round, a review) sets the issue aside with the reason `session timeout`. `deliver.sessionTimeoutMinutes` stays ignored.
- **GitHub App (preferred).** Set `DELIVER_APP_ID` and the private key as a file (`DELIVER_APP_KEY_FILE`) or as a command that prints it (`DELIVER_APP_KEY_COMMAND`, for example `op read …`), or the same as `app` in the [machine config](machine-setup.md#limits-per-machine) (`appId`, `keyFile` or `keyCommand`); the environment wins when any of the variables is set, and the log names the source (`session token: GitHub App (machine config)`). The loop mints an installation token for the repository of the run (contents, pull requests, issues and workflows write; no administration; an installation that does not grant workflows yet gets a token without it, and a workflow change is handed over) and renews it before a session starts when less than `--session-minutes` of it is left. A token lives one hour, so keep `--session-minutes` below 60 with an app. The loop's own plain reads of issues, pull requests and milestones of the repository use a token of the app too (the log says `loop reads: GitHub App`); a read that fails with it is repeated with your login, and writes and the merge always use your login. A failed mint sets the issue aside; the loop never falls back to your login. An Objective run (`--objective`) holds one token per repository, minted on first use: the app needs an installation in each, and a repository whose token cannot be minted is listed under "needs you" while the others go on. `--objective … --dry-run` prints the token source of each repository.
- **`DELIVER_SESSION_TOKEN`.** A fine-grained token limited to the repository. An Objective run uses it for every repository, so it needs access to all of them.
- **Neither.** The loop says that the session uses your login.

The key is never logged, written to events or the run folder, or passed to the session.

## Workflow changes

A workflow runs with the secrets of the repository and its `GITHUB_TOKEN`, so a pull request that adds, changes, deletes or renames a file under `.github/workflows/` or `.github/actions/`, or a `CODEOWNERS` file, is risk `high` whatever its `## Risk` says: it is reviewed on the strong tier, gets the second review when `models.secondReview` is set, and its merge is commented on the issue. The list is fixed in the skill (`high-risk-paths.json`); `deliver.protectedPaths` does not change it.

A loop repository also guards these files on GitHub. Commit `.github/CODEOWNERS` with your login (`gh api user -q .login`):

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
- Windows: `%USERPROFILE%\.local\bin\deliver-loop.cmd` and `deliver-loop.ps1`. PowerShell runs the `.ps1`, so Ctrl+C does not ask "Terminate batch job".

The launcher finds the installed `deliver` skill (project first, then your home) and runs `node <skill-dir>/scripts/deliver-loop.mts` with the arguments it gets, from the repository root. The installer removes the old `# >>> deliver-loop >>>` block from `~/.zshrc`, `~/.bashrc` and the PowerShell profiles, because a function of the same name hides the file. It reports when `.local/bin` is not in `PATH` and says how to add it; it never changes `PATH`. A second run changes nothing.

## Triage and learning

A bare `--objective` (last argument, or followed by another option) takes the current Objective of the owner of the repository (gate `objective-next`) and prints `objective: <owner>/<repo>#<nr> (<why>)`; with `--dry-run` it also prints the plan and starts no session. Without a ready Objective it prints the list with the states, starts nothing, creates no run folder and exits 0.

An issue that waits for you (hand-over, set-aside with a question, a blocked run) comes to you: in an `--objective` run the loop starts `deliver-triage` once per case in a role session and applies its result: it answers a fact-check question, takes an issue out of the run, re-runs a failed CI job once, or hands you a prepared decision or drafted follow-up under "needs you" ([three layers](../delivery/model.md#three-orchestration-layers)). A plain `--milestone` run does not triage. After a milestone the [retro](learn-from-runs.md#after-a-milestone) turns the run into draft PBIs and [lessons](learn-from-runs.md#lessons); later runs read the approved lessons.

## Resume and feedback

State lives in GitHub (issue, branch, pull request, checks). After a crash, a closed terminal or a stop, run the same command again: closed issues are not selected, an existing pull request goes straight to its checks. A session that ends `needs-decision` or `blocked` is set aside for the rest of the run and listed at the end with its reason. Answer in the issue, remove the label (`gh issue edit 43 --remove-label needs-decision`) and run again. A pull request that changes protected paths is no failure: it is listed under `needs you` (yellow) with its URL; merge it yourself. When nothing else can start, the loop waits for you: it polls the pull requests every 60 s for up to `--handover-minutes` (default 120, `deliver.handoverMinutes`; `0` skips the wait), reports `blocked` (a question) with an `attention` naming them, and goes on with the unblocked PBIs after your merge. A pull request you close is set aside (`closed by a person`); one that gets a conflict meanwhile gets one repair session. `stop` and Ctrl-C end the wait. When the time is over, run `/deliver` again (or the same command). PBIs that are `blocked_by` a handed-over PBI cannot run until then: the report lists them per pull request (`waiting for the handed-over pull request of #N`), the last line reads `waiting for a handed-over PR`, `results.jsonl` ends with `{"run":"finished","status":"waiting-for-handed-over",…}` and the exit code is 3 (`done` is 0, `blocked` is 2, `failed` after three harness failures is 5).

## Stage labels

The loop writes one label, `agent:handover`, on an issue it sets aside or hands to you, and removes it when the work goes on or is merged. The labels of earlier versions (`agent:implementing`, `agent:review`, `agent:changes`, `agent:approved`) are no longer written and are removed when found. Run the same command again after a stop, and an issue with an open pull request goes to a review of its head; with recorded findings for that head, or with `agent:handover`, to the implementer. A label or a pull request comment is never an approval: the sessions share the login of the loop and could write the loop's review comment themselves, so a resumed pull request is merged only after a review of the resuming run. The comment keeps the risk level of the run and, after `changes`, the findings: the level can only raise the risk of the pull request, never lower it (a resumed high-risk pull request is still handed to you). The loop creates the missing label at start (`node <skill-dir>/scripts/sync-labels.mts` does it by hand).

## Comments on the issue

Feature pull requests are transport; read the issue. The review text is on the pull request only; with `deliver.review.issueNote: true` every review round with a verdict is also summarized on the issue. When it hands an issue over or sets it aside, and after it merged a pull request of risk `high`, it comments the reason, the pull request and your next step. Each comment starts with a marker (`<!-- deliver-handover: <reason> <sha> -->`) and is posted once per reason and commit, also when you run the loop again.

## Progress events

The loop writes [agent-events](https://github.com/GravionLabs/agent-events) to `<run>.jsonl` in one directory per user (`$XDG_STATE_HOME/agent-events/`, else `~/.local/state/agent-events/`; Windows `%LOCALAPPDATA%\agent-events\`; `AGENT_EVENTS_DIR` overrides): the run, one task per issue with its pull request, progress, and an attention for an issue set aside. The session reports nothing itself. Displays such as [herdr](herdr.md) and [poimen](https://gravionlabs.github.io/poimen/guide/runs) read the file. Format and location: [jsonl-file binding](https://gravionlabs.github.io/agent-events/bindings/jsonl-file). `github-release finish` writes the publish check there as a run of its own (`ci.publish.ok` or `ci.publish.failed`).

An orchestrator reacts to the events `deliver.merged` (with `risk`), `deliver.handover` and `deliver.aside` (with `reason`, `deliver.aside` with the hold label) and `deliver.milestone.done` of the profile `deliver@2`; their fields are a contract in `references/loop.md` of `deliver`. The loops of all repositories write there; `run.started` names the repository, branch, worktree and machine in `origin`. An Objective run is one run there, with its run folder `deliver/<run>/` beside it: `run.started` names the Objective and the events carry `deliver.objective` and `deliver.repo`. A writer deletes only old runs of its own repository and old runs without `origin`. Older versions wrote to `<git-common-dir>/.agents/events/`; nothing is deleted there, and a display that reads only that directory sees no new runs. In a terminal the OSC 7501 state `blocked` names why it waits (`reason=handover`, `decision` or `risk-high`).

## Troubleshooting

Set-aside issue, missing ruleset or red check: [troubleshooting](../reference/troubleshooting.md).
