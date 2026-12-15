# ADR 0020: A PBI carries an expected risk that is the floor of its pull request

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-02
- Issues: #1366 (Feature #1362, decision D2)
- Amends: [ADR 0018](0018-the-risk-level-is-read-from-the-pull-request.md): the level is read from the pull request and from its issue
- Amended by: [ADR 0021](0021-an-additive-backward-compatible-interface-change-is-medium-risk.md): the risk table rates an additive, backward-compatible change of a public interface `medium`
- Amended by: [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md): the expected risk stays the floor of the review tier; `Merge: lead.` is superseded
- Superseded in part by: [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md): `deliver-lead` is removed; what this record says of it holds for the leaf flow of `deliver-loop`

## Context

ADR 0018 reads the risk level only from `## Risk` of the pull request, which the implementer writes. Some risk is known when the PBI is planned: a PBI that adds a persisted file format in a vault is `high` before a line of it is written. The implementer's claim alone is the whole gate, and the planner's knowledge is lost.

## Decision

- A PBI (or Bug) may carry a `## Risk` section: `Level: low|medium|high.` and a reason. `planner` writes it for every PBI it creates, `github-issue` fixes its form.
- The level of the PBI is the **floor**. The implementer may raise it in the `## Risk` of the pull request. Lowering it needs a sentence in that section: a line `Lowered: <why>` of at least three words. Without it the floor counts.
- `guard`, `merge-approved` and the choice of the review model read both levels. The gates use the level of the pull request when it is at least the floor or lowered with a sentence, else the floor. The review tier uses the higher of the two levels, a lowered pull request included.
- A person can accept a high risk at refinement: the lines `Level: high.` and `Merge: lead.` in the `## Risk` of the PBI. The lead then merges instead of handing over. Only the issue carries the marker; the same line in the pull request, which the implementer writes, counts for nothing. Protected paths, a missing level and every other hand-over stay as they are.
- A PBI without the section behaves as today: the level of the pull request counts alone. A pull request without `## Risk` is still handed over (ADR 0018), whatever the PBI says.
- `planner refine` reports a PBI without `## Risk` as not ready. The implementer brief of `deliver-lead` and the skill `deliver` pass the level of the PBI; `github-pull-request` writes at least that level.

## Consequences

- The expected level is set by planning or refinement, which a person sees, not by the session that does the work.
- The issue is found by the branch name `<type>/<nr>-<slug>`. A worker names its own branch: it could point a pull request at another issue. It can then only reach a floor or a marker that a person wrote there; protected paths, the diff floor of the review model and the checks do not depend on it.
- A person edits the PBI to change the floor or to accept a high risk; nothing else grants it.
- `Merge: lead` on a PBI with a level below `high` has no effect.

## Alternatives

- **The PBI level replaces the level of the pull request.** Rejected: the implementer sees the change and must be able to raise the level.
- **A label such as `risk:high`.** Rejected: the section carries the reason a person reads at refinement.
- **Lowering without a sentence.** Rejected: the floor would then bind nobody.
