# ADR 0028: The deliver App gets the workflows permission

- Status: Proposed
- Date: 2026-12-14
- Issues: #1758, #1757
- Amends: [ADR 0026](0026-a-repository-may-let-the-loop-merge-protected-paths-and-workflow-changes.md): its rejected alternative "Grant the deliver App `workflows`" and the consequence "a session cannot push a workflow change".

## Context

ADR 0026 lets the loop merge workflow changes, but kept the deliver App without the `workflows` permission (rejected 2026-12-08: the token sits in agent sessions, and a pushed workflow could read repository secrets). Every push that touches `.github/workflows/` was refused, and the loop handed the issue over (`workflow-push`, #1569) for a person to push the branch by hand. On 2026-12-14 the owner granted the App "Workflows: read and write". The minted installation token still lacked it, because `app-token.mts` asks only for contents, pull requests and issues (#1758).

## Decision

1. **The loop token asks for `workflows: write`** next to contents, pull requests and issues. No `administration`.
2. **An installation that does not grant `workflows` yet** answers the mint with HTTP 422. The loop then mints once more without `workflows` and logs it. A workflow commit of that token is refused at the push and ends in the `workflow-push` hand-over, whose reason says how to grant the permission.
3. **Mitigation:** every change under `.github/workflows/` or `.github/actions/`, and every `CODEOWNERS` change, is risk `high` whatever `## Risk` states: a strong review, a second review when configured, and a merge comment on the issue. The repository gets a `.github/CODEOWNERS` (#1757, PR #1760).

## Consequences

- A session pushes a workflow change itself. No hand-over is needed for the push, and ADR 0026's `mergeProtected` merges it after review and green checks.
- A token in an agent session can now write workflows. A pushed branch can run its workflows and read the secrets those workflows get. The high-risk review of #1757 is the guard before the merge, not before the push.
- **Open caveat:** the CODEOWNERS review is enforced by the ruleset, and an admin bypass on `main` still skips it. Until that bypass is removed or limited, the code-owner review is not a hard gate for a person with admin rights.
- ADR 0026's sentence "the deliver App still has no `workflows` permission" no longer holds where the installation grants it.

## Alternatives

- **Keep the App without `workflows` (ADR 0026).** Rejected: every workflow change waited for a person to push it, which stalled loops for hours.
- **Fail the run when the installation lacks `workflows`.** Rejected: one missing grant would stop all work in that repository, not only the workflow changes.
- **A second App only for workflow pushes.** Rejected: a second key and installation to manage for the same exposure.
