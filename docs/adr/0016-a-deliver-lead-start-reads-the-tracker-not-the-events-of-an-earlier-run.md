# ADR 0016: A deliver-lead start reads the tracker, not the events of an earlier run

- Status: Accepted
- Date: 2026-12-01
- Issues: #1312, #1308
- Supersedes: [ADR 0012](0012-delivery-runs-as-host-neutral-workflow-skills-next-to-the-loop-with-gates-in-scripts.md) in part: `State`, "any executor resumes from labels and events" becomes "a start reads the tracker"
- Builds on: [ADR 0013](0013-a-resume-never-merges-on-a-review-mark-workers-share-the-executors-login.md)
- Superseded in part by: [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md): `deliver-lead` is removed; what this record says of it holds for the leaf flow of `deliver-loop`

## Context

ADR 0012 put the state of a run into the `agent:*` labels and the agent-events, so that any executor on any host could resume a run. In `deliver-lead` this became a resume protocol: the first call of a new lead passed `--resume` and the run id of the lead before, or the script refused (`has no events of it`); `leafStep` replayed the events of that run, with stale workers, a resume counter and limit, verdict files bound to a review round by hash, and the completion of a half-written hand-over. An issue in `agent:handover` ended every run, and the hand-over comment named a resume command that did not go on. The loop never needed this: it goes on from the label, the pull request and the review marks.

## Decision

A call of the step script without `--result` is a start, and a start reads the tracker and nothing else:

| The tracker says                        | Next                      |
| :-------------------------------------- | :------------------------ |
| the pull request of the issue is merged | end, delivered            |
| no open pull request                    | the implementer           |
| an open pull request                    | the reviewer, at its head |

- The lead creates a run id for each start; it is no input. Calls with `--result` go on from the events of the same run; the step script refuses a start on a run that has events.
- The `agent:*` label decides nothing at a start. A leaf run on `agent:handover` is the person's decision and follows the table; the label is replaced when the first worker starts. A tree run still holds such a leaf.
- No verdict, review mark or event of another run decides. A mark of the executor's login only raises the risk level (ADR 0013 stays true).
- Events are still written, for displays and for the limits of the run. Limits count per run; the resume limit is gone.
- The hand-over comment names `/deliver-lead <nr>` as the next step.
- The loop's leaf driver (`deliver.leafFlow` `step`) starts a leaf the same way.

## Consequences

- The fewest states win: no resume step, no stale worker, no verdict lookup, no refusal for a run without events. `leaf.mts` is shorter.
- A verdict of an earlier run is never used: an approved pull request that was not merged is reviewed once more. That review is the accepted cost.
- A lead that died leaves its workers running; a new start does not wait for them. A worker that still pushes to the branch reaches the review of the new run or the guard before the merge.
- A refused worker start keeps the issue as it was; the next start goes on from the tracker.

## Alternatives

- **Keep `--resume` with the run id of the lead before.** Rejected: the lead has to know whether it resumes and remember the run id, and every interlocked replay path is a source of errors.
- **Resume from the label and the review marks, as the loop does.** Rejected for `deliver-lead`: an `approve` mark is no verdict (ADR 0013), so the label adds nothing the pull request does not say.
