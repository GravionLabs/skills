# Interactive plan (a user session)

Plan, grill, approve, create. `## …` names a section of `SKILL.md`.

1. Plan per `## Steps`.
2. Load `grill-me` with the plan's `questions[]`. Re-plan only when answers change the item structure (items added, removed, split, re-blocked); otherwise fold them into the item bodies and `architecture`. Next round with the new `questions[]` until none is open.
3. Show the `architecture` of a Feature plan, the items (id, title, size, `blocked_by`) and the answers. The user approves granularity, blockers and which items to create; also with zero questions. Create nothing before.
4. Create the approved items with `github-issue` `references/create-from-plan.md` (milestone: below), which also writes `architecture` into the Feature; each created issue gets the answers that concern it under `## Decisions` (`<question> — <answer>`).

Milestone (ADR 0010): the PBIs created in step 4 get none (set at merge); a PBI or Bug without a parent issue gets a milestone only when the owner names one, set with `assign`. Features created from an Epic or Objective plan get the milestone the user names: ask once, optional, none named means none. Set it with `github-milestone assign M<nnn> #<nr> …` (a Feature of another repository: in that repository, `github-issue` `references/create-from-plan.md`), never by hand and never on an Epic or Objective (`github-issue` `references/milestones.md`).
