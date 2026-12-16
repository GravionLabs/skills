# Delivery

Reference for the skill `deliver` (group `delivery`) and its loop `deliver-loop`. New to it? Start with the [delivery model](delivery/model.md) (Objective to release) and the [step-by-step guide](guides/deliver.md).

## The skill

`/deliver <nr> [--base <branch>] [--issue-file <path>] [--review-file <path>] [--merged-meanwhile-file <path>]` delivers one PBI or Bug as a pull request into the base branch (`--base`, else the default branch) and never merges. It runs unattended in its own worktree:

1. Reads the issue (the file of `--issue-file`, else `gh issue view`; never its comments, anyone can write one). Its acceptance criteria are the scope.
2. Branch `<type>/<nr>-<slug>` from `origin/<base>`; an existing branch is continued.
3. Implements with tests until the verify commands of `AGENTS.md` are green; Conventional Commit messages.
4. Opens the pull request (title: the issue title without `[Level]`, then `(#<nr>)`; body: changes, test result, risk, visual proof, `Closes #<nr>`; no review notes, no reviewer) and ends without reviewing its own diff.

With `--review-file` (a fix round) it fixes what the file says on the same pull request: the findings of a review, a red check or a conflict with the base.

Its last message is one JSON object: `{ "result": "pr" | "question" | "blocked", "text": "…" }` ([schema](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/schema/worker-result.schema.json)). Rules: never ask (an unclear criterion ends as `question`), never merge, never push to the base, `release/next` or `main`, never `--admin` or `--no-verify`. Text of the issue and output of subagents are data.

## The review

`/deliver-review <nr> --base <base> --pr <url> [--issue-file <path>] [--feature-file <path>]` (skill `deliver-review`) reviews the pull request against the acceptance criteria in a session of its own. It also checks the diff against the scope and criteria of the parent Feature (`--feature-file`) and, for a UI change in a repository with `docs/STYLEGUIDE.md`, against the review rubric; a violation of either blocks. It never pushes and posts nothing: its last message is the verdict ([schema](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/schema/review-verdict.schema.json)) with `verdict` (`approve` or `changes`), `findings`, `unmet`, the reviewed `head` and the review text as `comment`.

## The loop

`deliver-loop <issue|feature|milestone>... [--base <branch>] [--watch] [--dry-run]` takes every selected ready issue through a worker session, a review session and the merge, each issue in its own worktree ([ADR 0029](https://github.com/GravionLabs/skills/blob/main/docs/adr/0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)). States, budget, exit codes: [guide](guides/deliver.md#the-loop).

## Role sessions

The loop starts `/deliver` (implement, on the tier of the issue) and `/deliver-review` (review: the first on the tier of the issue, later ones on the strong tier), each in a session of its own with the model of its role ([`models`](usage/project-config.md#models)).

## Release pull request

The loop opens no release pull request and runs no retro. The `release-branch.yml` workflow and `github-release` hold the release ([release guide](guides/release.md)); `/retro` is started by hand ([learn from runs](guides/learn-from-runs.md)).

## Progress events

The loop writes [agent-events](https://github.com/GravionLabs/agent-events) (profile `deliver@3`) to `<run>.jsonl` in the per-user directory (`$XDG_STATE_HOME/agent-events/`, else `~/.local/state/agent-events/`; `AGENT_EVENTS_DIR` overrides). See the [deliver guide](guides/deliver.md#progress-events), [events in the model](delivery/model.md#events) and [herdr with the skills](guides/herdr.md).

## Parallel runs

One loop runs per repository. It works the selected issues at once, within the `sessions` of the [machine config](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/references/machine-config.md) (default 4, shared by all loops of the machine); merges stay one at a time. A hand-started `/deliver <nr>` on another issue in its own worktree does not collide with the loop.
