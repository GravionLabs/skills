# ADR 0014: An Objective lives in the leading repository of its outcome

- Status: Proposed
- Date: 2026-11-29
- Issues: #1266
- Supersedes: [ADR 0004](0004-objectives-coordinate-milestones-across-repositories.md) in part: the place of an Objective (one private coordination repository)

## Context

ADR 0004 put every `[Objective]` into one private coordination repository that stands above the member repositories. The Objective mode of that ADR was removed with #693; the level itself, its body and the `Requires:` lines stayed (`references/objectives.md` of `github-issue`).

The placement did not hold in practice. The coordination repository received one Objective. Every later Objective was created in the repository that leads its outcome, next to the Features that carry most of the work. `planner`, `deliver-loop --objective` and `retro --objective` take `<owner>/<repo>#<nr>` and never assumed a fixed repository. The coordination repository was archived on 2026-11-29.

## Decision

An Objective is an issue in the leading repository of its outcome: the repository that carries most of the work or owns the contract the others follow.

- There is no coordination repository. An Objective is addressed as `<owner>/<repo>#<nr>` like every other issue.
- Its children stay native sub-issues in the target repositories, also across repositories of the same owner.
- An Objective that affects a private repository lies in a private repository. A public Objective never names a private repository, neither in `## Affected repos` nor in a `Requires:` line.
- Everything else of ADR 0004 that survived #693 is unchanged: the level, the body, `Requires:`, no milestone, a human closes it.

## Consequences

- Easier: one repository less to know, to configure and to give a token access to.
- Easier: the Objective sits where its readers already work, and the project board shows it with its Features.
- Harder: there is no single list of all Objectives. The label `objective` across the owner's repositories is the list (`gh search issues --owner <owner> --label objective`).
- Harder: the author has to pick the leading repository, and to check its visibility against the affected repositories.
- A private Objective can have children in public repositories. Readers without access see neither the parent nor a private blocker (`references/objectives.md`, "Public and private").

## Alternatives

- **Keep the coordination repository (ADR 0004).** One list of all Objectives and one visibility rule. Rejected: nobody used it, an Objective there is far from the work, and it is one more repository in every rollout.
- **A Project field instead of an issue.** Rejected in ADR 0004 already: reachable by GraphQL only and without ordering.
