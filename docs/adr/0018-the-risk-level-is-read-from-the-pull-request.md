# ADR 0018: The risk level is read from the pull request

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-01
- Issues: #1308, #1319
- Supersedes: [ADR 0013](0013-a-resume-never-merges-on-a-review-mark-workers-share-the-executors-login.md) in part: `Marks only raise the risk level`
- Amended by: [ADR 0020](0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md): the expected risk of the issue is the floor
- Amended by: [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md): the risk level of the pull request no longer decides the merge of a ready issue
- Superseded in part by: [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md): `deliver-lead` is removed; what this record says of it holds for the leaf flow of `deliver-loop`
- Builds on: [ADR 0016](0016-a-deliver-lead-start-reads-the-tracker-not-the-events-of-an-earlier-run.md), [ADR 0017](0017-one-stage-label-two-limits-and-four-classes-of-ends.md)

## Context

The implementer reported its risk twice: in `## Risk` of the pull request and in a JSON result file in the run folder. The file lies outside the worker's worktree, so the brief made the worker write a draft and move it, and the executors tracked the level over rounds, runs and review marks. Both sources are the implementer's own claim: the file added no trust.

## Decision

- `guard`, `merge-approved` and the choice of the review model read the level from the `## Risk` section of the pull request (`Level: <level>.`), while the pull request is at the judged head. The legacy loop and `deliver-lead` read it the same way.
- Without the section, with an unknown word or with a body that cannot be read, the highest level is assumed and a person merges, whatever `deliver.mergeRisk` says.
- The implementer writes no result file; `guard` and `merge-approved` take no `--risk` and no `--result-file`.
- No level is carried over from an earlier round or run.
- Review marks still name the level for people. Nothing reads it: the rule of ADR 0013 that a mark only raises the risk has no reader left. The rest of ADR 0013 stays: an `approve` mark is no approval.

## Consequences

- A later session on the same pull request can state a lower level than an earlier one; the level shown on the pull request is the one that counts, and a person sees it.
- A worker, which shares the executor's login, can edit the body. It could write the result file before, so no protection is lost; the diff floor of the review model and the protected paths do not depend on the claim.
- A pull request a person opened without `## Risk` is handed over.
- `Tracker` has a new method, `pullBody`.

## Alternatives

- **Keep the result file beside the section.** Rejected: two sources of one claim, and the draft-and-move brief.
- **Count a missing level as `medium`.** Rejected: a missing section would then merge by default.
