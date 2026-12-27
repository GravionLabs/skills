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

An issue starts with a valid ready mark, no hold label (`interactive`, `needs-decision`, `decision:<type>`, …), no open `blocked-by` and no unmet `Requires:`. Otherwise it waits, with its reason in the log and the summary. It also waits (`touches the files of #<r>`) while an issue that runs has a `Touches:` line sharing a path with its own (equal, or a directory above the other), until that one is approved (stacking, below), merged or ended; an issue without the line is not held by this. Shared docs files do not count: a Markdown file below `docs/` (not `docs/adr/`) and a `CHANGELOG.md` overlap nothing, a conflict in one is merged by the conflict worker.

## Stacking

An overlapping issue starts stacked on a running issue P ([ADR 0030](https://github.com/GravionLabs/skills/blob/main/docs/adr/0030-the-loop-stacks-an-overlapping-issue-on-an-approved-predecessor-s-branch.md)); only a `Touches:` overlap stacks, a `blocked-by` or `Requires:` holds as before.

- Start: P's review approved its current head in this run (P is merging), and every running issue the follow-up overlaps is P or below P in P's stack. Chains are allowed (14 on 13 on 12). Otherwise it waits as above. The log says `#<nr> start: <title> stacked on #<P> (<branch>)`; `--dry-run` prints `start stacked on #<P>` where an issue would stack once the ones before it are approved.
- Base: the worker gets `--base <P's branch>`, its pull request goes into P's branch and its review diffs against it.
- Guard: a pull request whose base is not the run's base is never merged and never handed to auto-merge; its wait for P is no missing merge.
- Retarget: after P merged, the loop retargets the pull request to the run's base, merges `origin/<base>` into its branch and pushes (a conflict starts a worker), reviews the new head and merges it only when it contains the base's tip read after the retarget.
- Back to waiting: when P ends as needs you or is stopped, the follow-up ends its current session and waits with `stacked on #<P>, which needs you`; its pull request stays open into P's branch. It is no end of its own: the summary lists it under waiting (exit 2). With `--watch` it starts again in the same run once P merged or is approved again.

## Reads from pinax

With [pinax](https://github.com/GravionLabs/pinax) `0.14.0` or newer on `PATH`, the selection reads the issues, parents, sub-issues, blockers, milestones and ready-mark comments of the run's repository from its local copy. Everything else stays with `gh`: tags, merge commits, compares, branches and the permission of a marker's author.

- Each round runs `pinax refresh` once; the log names the `as_of` of the copy. `pinax` gets the token of the GitHub App as `GH_TOKEN` when there is one.
- Other repositories (an upstream of a `Requires:` line, a parent or blocker elsewhere) are read from pinax too when their owner is the run's owner (case-insensitive) or the machine config lists them in `trustedRepos` (`owner/name` or `owner/*`, case-insensitive); every other repository stays with `gh`. Such a read has no token of the GitHub App (it is installed for the run's repository only), so pinax uses your login. Each of them is refreshed once per round, on its first read; the first read of one without a local copy is a full sync and the log says `pinax: first sync of <repo>` with `rest_calls` and `graphql_points`. A failed `pinax` call on one reads that repository with `gh` for the rest of the run, with one log line.
- A blocker pinax does not know, or one closed without a state reason, is read with `gh`.
- Before an issue starts it is read from GitHub once more, with the whole rule above. Closed or held there, it waits with that reason.
- Without a pinax of that version, or after a `pinax` call that fails, times out (60 s) or prints no JSON, the round reads with `gh` and one line says why. A dry run writes these lines to stderr.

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
| merging -> merged    | GitHub's auto-merge, or the loop when the checks are green (below)    |
| any -> needs you     | budget used, a question of the worker, red on the base too, see below |

- Budget: 5 worker sessions per issue and run, whatever starts them; reviews are not counted. The sixth is never started.
- Tiers: worker sessions 1–3 on the tier of the issue, 4–5 on `strong`. Every review runs on `strong` (on `fast` a first review missed a defect `strong` found, #1804).
- Review brief: built by the loop from the issue's acceptance criteria (and its Feature's), the verdict before, the diff of the pull request against the base (a diff over 60,000 characters is cut and says so) and a short checklist (design blocks in two cases only, as in `code-review` `references/design-findings.md`); the verdict format is the JSON schema of the session. The reviewer reads no skill file. After a conflict worker whose head changes no line of the approved diff (only the merge of the base), the review checks only that merge.
- Worker brief: lists by path every `<lang>-implementation` and `<lang>-test` found in the installation of `deliver`, else in `.agents/skills` or `.claude/skills` of the worktree, else of the checkout the loop runs in; the worker reads those of a language before its first edit. None found: one log line per run with the hint `/skills-manage <stack>`. Every other skill comes from the installation of `deliver` only.
- Approval: kept in memory, bound to the reviewed commit; no label or comment approves. A restart reviews again.
- Needs you also: a pull request a person closed, no merge 60 minutes after the last change, worktree work that a checkout would lose, an error.
- The issue's pull requests are those into the base or into a branch of another issue (`<type>/<nr>-…`). Only one merged into the base is `merged`; one merged into another branch is a needs you naming it, and the issue stays open. A worker continues an open pull request into its own base.
- The merge closes the issue and removes `.worktrees/wt-<nr>` (never with unpushed work).
- After a merge of this run (its own or its auto-merge) the head branch is deleted on GitHub, unless an open pull request has it as head or base; a failed delete is one log line. While an issue stacked on it (above) runs, the delete waits for that issue to end (merged, needs you, waiting or stopped) and then happens under the same conditions, once; its retarget alone is not enough, the short review after it still reads the branch. A merged issue that only waits for this holds no other back, and nothing new stacks on it. The branch of a pull request only found merged stays.
- Hand-off: when the base's rulesets have required status checks, the loop enables auto-merge once per approval, pinned to the approved commit (`gh pr merge --auto --match-head-commit`), with the merge method of the base. GitHub merges when the required checks passed. While it waits, the loop reads the pull request (with `autoMergeRequest`) and the combined check state of the head (one GraphQL query); the single checks only when that state is failure, for the worker's log tail.
- Auto-merge goes off before every worker on the pull request (red check, conflict), before every review (a new head, a restart) and before a needs you. A new approval enables it again for its commit. Without required checks (GitHub would merge before any check ran), or when GitHub refuses auto-merge, the loop merges by itself as below.
- Green (the loop merges): one read in which every required status check of the base's rulesets is present and passed. Without required checks, or while one is missing: every check passed in two reads 60 s apart.
- While checks run, the loop reads every 60 s; while a refused merge, a waiting auto-merge or anything else stays unchanged after green checks, up to every 180 s. It reads the checks again only for a new head, a pending or missing check, the second green read, or after a refused merge. Its REST reads are conditional (ETag): an unchanged answer (304) costs no quota. Below 1000 calls left of the token's quota it waits for the reset and says so in one line.
- Reads of waiting pull requests within 2 s of each other go out together (#1835): two or more in one GraphQL query (`graphql:pulls`) with the state, head, mergeability, auto-merge and the check suites, check runs and statuses of each head; the check reads of that turn take its answer (a red check is read with REST, for its job). A single pull request is read alone, as before. A failed or rate-limited query falls back to those reads at once, without a wait.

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

## Output and events

Console (`loop/output.mts`): status lines with the time (`#<nr> start: <title> (<n> open)`, `#<nr> waits for #<blocker>: <reason>`, the result of each session, `#<nr> merged: <url>`), the progress bar when an issue starts, and the text and tool calls (`· Bash <command>`, dimmed) of every running session, indented with `#<nr>`. Colour only on a terminal without `NO_COLOR`.

Run folder `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/` (`DELIVER_STATE_DIR`): `loop.log` (the console lines without colour) and the session logs. Agent-events `<run>.jsonl` in `AGENT_EVENTS_DIR`, profile `deliver@3` (`schema/deliver-profile-3.schema.json`): one task `issue-<nr>`, steps `work-<n>` (`deliver.cause`: new, review, check, conflict, no-result), `review-<n>` (`deliver.verdict`) and `merge`; `deliver.worker` and `deliver.session` name each session; `task.finished` carries `deliver.end` and `deliver.gh` (the issue's `gh` calls: `calls`, `notModified`, `limitWaits`, `points` of the GraphQL queries that report their cost, and the same per route key in `byRoute`), `run.finished` the run's `deliver.gh`; the end of a run prints its GraphQL calls with their points and its five most expensive routes (most calls not answered 304). Events are a report: the loop reads none.
