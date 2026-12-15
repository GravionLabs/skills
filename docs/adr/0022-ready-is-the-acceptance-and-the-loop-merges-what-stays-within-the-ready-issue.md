# ADR 0022: Ready is the acceptance, and the loop merges what stays within the ready issue

- Status: Accepted; the risk level as review tier, the listing of risks above plan, and the protected-path and workflow rules of the merge superseded in part by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md). The rule that `ready` is the acceptance stays
- Date: 2026-12-04
- Issues: #1426 (Feature #1418)
- Amended by: [ADR 0025](0025-the-bug-of-a-red-base-is-delivered-without-a-ready-mark.md) (the Bug of a red base that the loop filed starts without a ready mark)
- Amended by: [ADR 0026](0026-a-repository-may-let-the-loop-merge-protected-paths-and-workflow-changes.md) (with `deliver.mergeProtected` the loop merges protected paths and workflow changes too)
- Amends: [ADR 0018](0018-the-risk-level-is-read-from-the-pull-request.md): the risk level of the pull request no longer decides the merge of a ready issue. [ADR 0020](0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md): the expected risk stays the floor of the review tier, and `Merge: lead.` is superseded. [ADR 0011](0011-objective-runs-in-three-layers-loop-code-deliver-triage-poimen-as-host.md): the protected-path rule of the owner.

## Context

On 2026-12-03 every running `deliver-loop` stopped for one of two reasons: a pull request at `Level: high.` above `deliver.mergeRisk` was handed over, and a PBI that changed a protected path (`package.json`, `.agents/`, `.github/`) was made `interactive`, which the loop skips. A readiness check plus a separate risk acceptance was rejected by the owner as twice the work for one decision: an issue that is ready but still waits for a person is not ready.

## Decision

1. **Only the owner sets `ready`.** One answer per list (Feature or milestone) in `refine` sets it on the checked items, and that answer is the acceptance of their scope, decisions and risks.
2. **The loop merges a ready issue's pull request** after the review approves it and its checks are green, whatever its risk level. A pull request riskier than its issue is merged, recorded, and listed under "Risks above plan" in the release pull request, which the owner merges.
3. **Protected paths:** a protected path named in the ready issue is merged. An unnamed one goes to the owner. Every change under `.github/workflows/` goes to the owner (CI with secrets).
4. **`interactive` marks only work that needs a person while it is done**: a store submission, secrets, a test on a device. A protected path is no reason for it.

`deliver.mergeRisk` and `Merge: lead.` are not read for a ready issue. The risk level keeps its job of setting the review tier and documenting what could break. An issue without a valid ready mark keeps the rules of ADR 0018 and ADR 0020 until the rollout of #1373.

## Consequences

- The acceptance of a risk is one decision, the ready mark, taken at refinement by the owner and bound to the text of the issue.
- A worker cannot grant itself a merge: the ready mark is written by the owner, and the protected-path and workflow rules read the issue, not the pull request.
- The owner reviews risks in the release pull request instead of one pull request at a time.

## Alternatives

- **A separate risk-acceptance block and a batch merge.** Rejected by the owner on 2026-12-04: twice the work for one decision.
- **Keep the risk level of the pull request as the merge gate.** Rejected: every high-risk PBI of a product then stops the loop, whatever the owner has accepted.
