# Standalone Issue Workflow

One issue without child issues (a PBI, a Bug, a Feature without PBIs), worked in a session. The steps are those of `deliver` (its `SKILL.md`, "Steps": read, branch, implement, verify, pull request); this file names only what differs.

- Branch name per `conventional-commits.md`; `<base>` per `release-branches.md`.
- A Feature is done by its Definition of Done, the others by their criteria.
- Before the pull request run `code-review` once on `git diff origin/<base>...HEAD` and fix every blocking finding.
- Push, then create the PR with the `github-pull-request` skill (`base_branch: <base>`), not with the script of `deliver`; the skill owns title and footer.
- An issue with a parent: check that it is linked as a native sub-issue (`sub-issues.md`, "Verify").
- A PBI that needs an ADR before its implementation: `planner` `references/slicing.md`, "ADR first".
- Bug issues require a regression test in the PR — do not close without one.
- If asked to also merge: never with failing checks, `gh pr checks <nr> --watch --interval 60` first (each poll is a GraphQL query, the default 10 s drains the budget); the merge method per base is in `release-branches.md`.
