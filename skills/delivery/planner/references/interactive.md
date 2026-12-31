# Interactive plan (a user session)

Plan, grill, approve, create. `## …` names a section of `SKILL.md`.

1. Plan per `## Steps`.
2. Load `grill-me` with the plan's `questions[]`. Re-plan only when answers change the item structure (items added, removed, split, re-blocked); otherwise fold them into the item bodies and `architecture`. Next round with the new `questions[]` until none is open.
3. Show the `architecture` of a Feature plan, the items (id, title, size, `blocked_by`) and the answers. The user approves granularity, blockers and which items to create; also with zero questions. Create nothing before.
4. Create the approved items with `github-issue` `references/create-from-plan.md` (milestone: below), which also writes `architecture` into the Feature; each created issue gets the answers that concern it under `## Decisions` (`<question> — <answer>`).

Milestone: ask once, optional, for the milestone of the Features created from an Epic or Objective plan; none named means none. Everything else, and how a milestone is set, is in `github-milestone`.
