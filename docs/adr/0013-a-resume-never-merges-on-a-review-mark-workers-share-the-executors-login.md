# ADR 0013: A resume never merges on a review mark, because workers share the executor's login

- Status: Accepted; the round record of a verdict in the agent-events and the risk level of the marks superseded in part by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md). The threat model and the rule that no mark on GitHub authorizes a merge stay
- Date: 2026-11-28
- Issues: #1222
- Superseded in part by: [ADR 0018](0018-the-risk-level-is-read-from-the-pull-request.md): `Marks only raise the risk level`
- Builds on: [ADR 0009](0009-deliver-loop-runs-role-sessions-and-keeps-the-stage-in-labels.md), [ADR 0012](0012-delivery-runs-as-host-neutral-workflow-skills-next-to-the-loop-with-gates-in-scripts.md)
- Superseded in part by: [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md): `deliver-lead` is removed; what this record says of it holds for the leaf flow of `deliver-loop`

## Context

After a valid verdict the executor (`deliver-loop` or `deliver-lead`) comments `<!-- deliver-review: <verdict> <sha> [risk=<level>] -->` on the pull request (`recordVerdict`). Until now a resumed run read these marks (`recordedVerdicts`, `reviewMarks` in `tracker/github.mts`): `agent:approved` with an unedited `approve` mark of the executor's login for the current head went straight to the merge gate, and the mark's `risk=` level counted for the merge.

The workers (implementer, reviewer, repair) run under the same OS user and the same GitHub login as the executor. A worker can post the same comment on its own pull request. The login check of `reviewMarks` keeps out other people but not the executor's own workers, so a worker could approve its own pull request for the next resume and give it a low risk level.

## Decision

**Threat model.** Workers share the executor's OS user and GitHub login. Whatever the executor can write, a worker can write too: pull request comments, labels, and every file in the run folder and the events directory.

**Marks are no approval.**

- An `approve` mark never leads to a merge. A resumed pull request in `agent:approved` with only a mark for its head is reviewed again by a review session of the resuming executor; the merge follows that session's verdict. This holds for `deliver-loop` (both values of `deliver.leafFlow`) and for `deliver-lead`.
- A verdict of the same run counts as before when the executor can tie it to its own round record: the `step.finished` of the review round in the run's agent-events names the head and the SHA-256 of the verdict file, and the file is unchanged. #1183 implemented it in `deliver-lead`, #1312 removed it; since #1660 the leaf flow records it (`roundRecord` in `leaf-review.mts`, `deliver.verdictSha256`, of the merged file of a round of two reviewers) and `merge-approved` compares it (`--verdict-sha256`): a changed file or a call without the hash merges nothing.
- `changes` marks keep working: they only hold a pull request back, and a resumed `agent:changes` hands their findings to the implementer.
- A pull request handed over for its risk (`agent:handover`) may go to the merge gate again on a mark only together with that hold: the gate hands it over again and never merges it.
- `recordVerdict` stays: people read the marks, and the `changes` resume uses them.

**Marks only raise the risk level** (`markRisks` in `review.mts`, used by both executors). With a level from a result file of the run or of an earlier run, every mark level counts and the highest wins. Without one, only a mark level above `medium` counts: a pull request without a level counts as `medium` at the loop's merge gate (the `merge-approved` gate of `deliver-lead` hands it over), so a `low` mark is never the only source, and a `high` mark is never lost, also on a resume from another run folder (an Objective run, another clone, a deleted run folder). A resume never lowers the risk level.

## Consequences

- A resume from `agent:approved` costs one review session more than before.
- A pull request whose level was known only from a mark is handed over, or held at `medium`, instead of merged at the recorded level.
- **Remaining gaps.** This ADR does not close them; only an isolated worker account does:
  - Verdict, result and event files stay writable by a worker, and a result file with a low risk level is not detected.
  - The leaf flow ties a verdict to its round record in the agent-events (#1660): a worker has to rewrite the verdict file and that record together.
  - The loop (`deliver.leafFlow: legacy`) keeps no round record: it reads the verdict file of a review it runs right after the session, so a parallel worker only has to write that review's verdict file in the run folder before the loop reads it.
  - The worker token has contents write on the repository: a worker can push, and with the executor's login it can still comment, label and edit its pull request.

## Alternatives

- Sign the marks: the key would be readable by the workers under the same user.
- Run workers under a separate user, container or GitHub account: closes the gaps above, but out of scope for now.
- GitHub rulesets that require an approving review: a second account is needed to approve, which the executor does not have.
