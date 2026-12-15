# ADR 0027: The fix-round cap stays four and the fast tier stays low risk only

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-13
- Issues: #1665

## Context

A leaf gets at most four fix rounds (`FIX_ROUNDS`, `gates/limits.mts`). A pull request of `low` risk is reviewed on the fast tier with the light review, the others follow `models.reviewByRisk` (`DEFAULT_REVIEW_BY_RISK`, `resolve-model.mts`). Both values were set by judgment, and published work gives no number for either: Stripe reports at most two CI rounds for its agents, and routing studies report savings without a measurement for coding.

The numbers below come from the agent-events of all loop runs on the owner's machine, 2026-11-29 to 2026-12-13: 893 issues with an outcome. Review rounds per issue = fix rounds + 1 for a reviewed issue; 0 is an issue that ended without a review, and a review after an update of the branch counts too.

| Review rounds | Issues | Merged | Aside | Hand-over |
| ------------: | -----: | -----: | ----: | --------: |
|             0 |    208 |    159 |    24 |        25 |
|             1 |    427 |    399 |    16 |        12 |
|             2 |    158 |    151 |     5 |         2 |
|             3 |     71 |     56 |    14 |         1 |
|             4 |     14 |     14 |     0 |         0 |
|           5–6 |     15 |     13 |     2 |         0 |

Average review rounds per merged issue by risk:

| Risk   | Review rounds | Merged issues |
| :----- | ------------: | ------------: |
| low    |          1.08 |           264 |
| medium |          1.44 |           379 |
| high   |          1.17 |           136 |

## Decision

1. **The cap stays four fix rounds** per issue and run; a fifth sets the issue aside as `needs-decision`.
2. **The fast tier with the light review stays for `low` risk only.** `medium` is reviewed on the standard tier, `high` on the strong tier.

Reading of the numbers:

- Review rounds three and four still end in a merge in most cases (70 of 85), so a lower cap would hand over work the loop finishes.
- `low` needs the fewest rounds, and there is no data on `medium` with the fast tier, so the fast tier is not widened.

## Consequences

- No value changes. A test (`test/skills/delivery/deliver-defaults.test.ts`) pins both defaults: changing one needs a new ADR that supersedes this one.
- A repository can still set its own `models.reviewByRisk`; this ADR is about the default.
- The question is reopened when the run report (#1655) over at least 30 runs with the new gate fields shows a different picture.

## Recompute the numbers

One of:

- `retro` `scripts/run-metrics.mts` over the run folders (`--run <path>`, repeatable): the outcome, risk, `reviewRounds` and `fixRounds` of each issue.
- The agent-events of the runs: the review steps of `deliver.worker` per issue, and `deliver.merged` / `deliver.handover` / `deliver.aside` for its outcome.

## Alternatives

- **A lower cap.** Rejected: most issues that reach review round three or four still merge.
- **The fast tier for `medium` too.** Rejected: no run measured it, and `medium` already needs the most rounds.
