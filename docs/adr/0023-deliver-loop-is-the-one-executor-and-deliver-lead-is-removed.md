# ADR 0023: `deliver-loop` is the one executor, `deliver-lead` is removed

- Status: Accepted; the Objective run of the loop and the rule that no loop part retires (gates, leaf driver) superseded in part by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md). `deliver-loop` stays the one executor
- Date: 2026-12-04
- Issues: #1454 (Feature #1453), #1285
- Supersedes: [ADR 0012](0012-delivery-runs-as-host-neutral-workflow-skills-next-to-the-loop-with-gates-in-scripts.md) in part: "Executor 2", the workflow skill `deliver-lead` on a host, and the rule "Small and flat leads". The gate scripts, the dependency direction, the state in labels, the merge target and the retro of ADR 0012 stand.
- Builds on: [ADR 0011](0011-objective-runs-in-three-layers-loop-code-deliver-triage-poimen-as-host.md), [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)

## Context

A Feature, a milestone or an Objective can be delivered by `deliver-loop` (code drives everything) or by `deliver-lead` (a model executes each action a step script names). Both carry their own tree and Objective logic: the loop in `deliver/scripts/objective.mts` and `objective-run.mts` (915 lines), the lead in `deliver-lead/scripts/` (`tree.mts` and its frontier, member and triage flows, about 2,700 lines). The loop already drives each leaf with the step script of the lead. ADR 0012 let the two exist side by side without saying which one is used when (#1285).

## Decision

The owner chose option 1 on 2026-12-04.

1. **`deliver-loop` is the one executor** for a leaf (PBI, Bug), a Feature, a milestone and an Objective, on every host, in CI and with Copilot. The default executor is the same in all four situations: the loop. The loop needs no model for its control flow, so a tree run costs no lead tokens and cannot skip or reorder a step.
2. **`deliver-lead` is removed**, as a skill and with its tree, frontier, member, triage and Objective scripts and their references. A person who wants to watch one issue runs `/deliver <nr>`.
3. **What the loop still uses of the lead moves.** `leaf.mts` and `step.mts` (the leaf flow, the types the leaf driver imports) move into `deliver`, so the loop has no dependency on a removed skill. The three host adapters (`host-poimen`, `host-orca`, `host-claude-code`) are no longer named by a delivery flow; whether they stay is decided in their own PBI.
4. **No loop part retires.** The gates, the leaf driver and the Objective run of the loop stay.

The removal and the move are done by the following PBIs of Feature #1453, not by this record.

## Consequences

- One implementation of the tree, the frontier and the Objective logic instead of two.
- The delivery scripts shrink by about 2,700 lines; the tests of the lead flows go with them.
- A lead session with live workers on a host (ADR 0012, "Executor 2") is no longer offered. The poimen `wait_any` wake that motivated it is not used for delivery.
- Docs that name `deliver-lead` (skill reference, handover notes, site guides) are updated in the same PBIs.
- #1285 is answered by this record: the default executor is the loop in all four situations and no loop part retires.

## Alternatives

- **Lead only for trees**; the loop keeps single repositories and Objectives run through the lead. Rejected: a model executes control flow that code does better, and it spends tokens while it waits.
- **Keep both** and move the shared logic into one module. Rejected: two executors stay to maintain, test and document for one flow.
