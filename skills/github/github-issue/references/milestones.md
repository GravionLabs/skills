# Milestones and the issue levels

A milestone is a roadmap entry of Features and the record of what a release shipped ([ADR 0010](https://github.com/GravionLabs/skills/blob/main/docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md)). The rule is written here once; `planner`, `roadmap` and `github-milestone` follow and check it. Its title is `M<nnn>` (three digits, `M001` to `M999`; the lookup accepts `M11` for `M011`), see `github-milestone`. How milestones fit the path from Objective to release: [delivery model](https://gravionlabs.github.io/skills/delivery/model).

| Level     | Milestone                                                                                                                                                                                                                                   |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Objective | Never (it spans repos and releases).                                                                                                                                                                                                        |
| Epic      | Never.                                                                                                                                                                                                                                      |
| Feature   | Planned: the release it is meant to ship in (rough roadmap), or none. Moves when its last PBI ships later.                                                                                                                                  |
| PBI       | With a parent issue: not planned. Set at merge into `release/next` by GravionLabs/ci `release-branch.yml`: the milestone it ships in. Without a parent issue: may be planned, only when the owner names a milestone (decision 11).          |
| Bug       | Like a PBI: without a parent issue it may be planned when the owner names a milestone (urgency is otherwise a label); with a parent issue it is planned through its Feature. The merge sets the release milestone, replacing a planned one. |

A `release-test` is the exception: it is created in its milestone and stays there.

Only `github-milestone assign M<nnn>|none #<nr> …` sets or clears a milestone; never the milestone flags of `gh issue edit`.

## Closing

An issue closes when its PR is merged into `release/next` (comment "ships with <milestone>", `release-branch.yml` of GravionLabs/ci), also its PBI or Feature parent once all sub-issues are closed; an Epic is never closed this way, an Objective is closed by a human only (`objectives.md`). `close-release-issues` (GravionLabs/ci) is the safety net when the release lands on `main`. "Released" means a closed milestone (`github-milestone close`), not a label. A reverted PR: reopen its issues by hand (`github-release` `references/closing.md`).
