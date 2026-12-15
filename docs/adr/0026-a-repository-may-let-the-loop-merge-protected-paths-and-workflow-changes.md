# ADR 0026: A repository may let the loop merge protected paths and workflow changes

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-13
- Issues: #1727, #1728
- Amends: [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md): a protected path the ready issue does not name, and a workflow change, no longer always go to the owner.
- Amended by: [ADR 0028](0028-the-deliver-app-gets-the-workflows-permission.md) (Proposed): the deliver App gets `workflows` write

## Context

The merge guard (`gates/guard.mts`) hands every pull request to the owner that changes a protected path its ready issue does not name, and every change under `.github/workflows/`. In the runs of 2026-12-12 and 2026-12-13 such hand-overs, together with the release pull requests that only the owner merged, left green work waiting for hours (for example helix#1625: a new package needs its own `package.json`). On 2026-12-13 the owner decided that every pull request merges as soon as it is green.

## Decision

1. **`deliver.mergeProtected: true` in `.agents/config.json` turns the path checks of the merge guard off.** Protected paths, named or not, and workflow changes pass.
2. **What stays:** the review verdict, the required checks, the merge queue, a level in `## Risk` of the pull request, and changed files that can be read. Each of these still hands over or blocks as before.
3. **The review floor stays:** a pull request that changes a protected path is still reviewed on the strong tier, because `review-floor.mts` calls the guard without the key.
4. **Read at the merge base**, like `protectedPaths`: a pull request that sets the key counts from the next one on.
5. **Default `false`.** A repository opts in; the owner switched all repositories with the release/next flow on 2026-12-13 (#1729).

## Consequences

- No pull request of a loop waits for the owner for its paths. The owner sees what merged in the release, which merges itself too (GravionLabs/ci#347).
- A change to CI, the project config or a manifest ships after one review and green checks. The strong review tier for protected paths is the remaining guard.
- The deliver App still has no `workflows` permission: a session cannot push a workflow change. A person pushes such a branch; the loop then merges it.

## Alternatives

- **Empty `protectedPaths`.** Rejected: workflow changes of a ready issue would still hand over, and the review floor would lose its signal for protected paths.
- **Grant the deliver App `workflows`.** Rejected (2026-12-08): the token sits in agent sessions, and a pushed workflow could read repository secrets.
