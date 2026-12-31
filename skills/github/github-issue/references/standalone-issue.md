# Standalone Issue Workflow

Full lifecycle for a single issue without child issues: read → branch → implement → verify → PR.

Applies to: **PBI**, **Bug**, **Feature** (no PBIs).

## Phase 1 — Read + Branch

1. Read issue: `gh issue view <nr> --json title,body,labels`
2. Derive the branch name `<type>/<nr>-<slug>` per `conventional-commits.md` (type from the issue title after stripping the level prefix)
3. Resolve the base branch `<base>` once per `release-branches.md`: `pwsh <github-release dir>/scripts/Get-ReleaseState.ps1 -Mode base -Issue <nr>` (the default branch; working through a milestone: add `-Branch release/next`; a `warning`: run `github-release cut` first). Create branch: `git fetch origin <base>; git checkout -b <branch> origin/<base>`
4. Note the parent from the body's first line (`Parent Epic: #N` / `Parent Feature: #N`), if present. Closing this issue updates the parent's progress automatically via its native sub-issue link — there is nothing to tick afterwards.

## Phase 2 — Implement + PR

5. Implement per `implementation`; a Feature is done by its Definition of Done, the others by their criteria.
6. Run `code-review` once on `git diff origin/<base>...HEAD`; fix every blocking finding before the pull request.
7. Push, then create the PR with the `github-pull-request` skill (`base_branch: <base>`); the skill owns title and footer.
8. An issue with a parent: check that it is linked as a native sub-issue (`sub-issues.md`, "Verify").

## ADR first

A PBI that needs an ADR before its implementation is split into an ADR PBI and an implementation PBI, the implementation PBI `blocked_by` the ADR PBI (`planner` `references/slicing.md`, "ADR first"). Never one issue with two pull requests.

## Constraints

- Bug issues require a regression test in the PR — do not close without one
- If asked to also merge: `gh pr merge <nr> --squash` into `release/**`; `gh pr merge <nr> --merge` into `main` (the `main` ruleset allows only merge commits, never squashed; `gh pr checks <nr> --watch --interval 60` first; each poll is a GraphQL query, the default 10 s drains the budget)
