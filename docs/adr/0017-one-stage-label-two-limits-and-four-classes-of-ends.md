# ADR 0017: One stage label, two limits and four classes of ends

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-01
- Issues: #1308, #1318
- Supersedes: [ADR 0009](0009-deliver-loop-runs-role-sessions-and-keeps-the-stage-in-labels.md) in part: `Label state`
- Builds on: [ADR 0013](0013-a-resume-never-merges-on-a-review-mark-workers-share-the-executors-login.md), [ADR 0016](0016-a-deliver-lead-start-reads-the-tracker-not-the-events-of-an-earlier-run.md)
- Superseded in part by: [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md): `deliver-lead` is removed; what this record says of it holds for the leaf flow of `deliver-loop`

## Context

Since a start reads the tracker only (ADR 0016), four of the five `agent:*` stage labels steer nothing in `deliver-lead`. Six counters limit a run, each with its own reason text, a conflict at the merge has a step of its own that does what a fix round does, and about 30 reason sentences end a run, so a person has to read the sentence to know what to do.

## Decision

- **One label.** An executor writes `agent:handover` only, when it hands an issue to a person, and removes every `agent:*` label when the work goes on or is merged. `agent:implementing`, `agent:review`, `agent:changes` and `agent:approved` are not written any more.
- **Two limits.** At most two fix rounds per issue and run, and one second try per worker step that ended without a result, whatever the cause. Nothing else is counted.
- **No conflict step.** A pull request that conflicts with the base at the merge gets a fix round whose task is to merge the base.
- **Four classes.** Every end without a merge is `owner-merges`, `owner-decides`, `failed` or `refused`; the reason stays the free sentence.
- The legacy loop writes the same label and uses the same limits gate. It goes on from the open pull request: a review at its head, the implementer with the findings of a `changes` mark of that head, and for `agent:handover` as before.

## Consequences

- The board no longer shows whether an issue is being implemented or reviewed; the events show it.
- A second harness failure of one step hands the issue over, also under the loop, which still waits between harness failures.
- A conflict can use both fix rounds; after review findings used them, a conflict goes to a person.
- A reader of a removed label (`github-milestone` `migrate` detects work in flight by any `agent:*` label, besides open pull requests) sees less.

## Alternatives

- **Keep the labels for the board.** Rejected: a label that steers nothing is a state that can be wrong.
- **Keep a limit per cause.** Rejected: the cause changes the reason sentence, not what happens next.
