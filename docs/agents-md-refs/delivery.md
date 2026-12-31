# Group `delivery`

What each skill does and the constraints of the group. Read before changing any skill of this group (or adding one). The loop has a file of its own (`AGENTS.md`).

## Skills

- `deliver`: delivers one PBI or Bug as a pull request, never merges it; holds `deliver-loop`. With `governance.specMap` its converge step (`references/converge.md`) checks each scenario of the issue's spec delta (spec, code, green test) before the pull request.
- `deliver-review`: reviews a pull request of the loop and returns the verdict; never pushes. Its UI rules are in `references/rubric.md`, loaded only for the file patterns `SKILL.md` names (#1598).
- `grill-me`: interviews the user until no decision is left open.
- `handoff`: writes the session as a handoff file for another session; its `Directory:` line is read by the session-start hook of `context-statusline`.
- `host-poimen`: maps the host verbs `start-worker` and `wait-any` to poimen.
- `planner`: plans an issue one level down (the shared plan core is in `SKILL.md`, each mode has one reference file it loads); a Feature plan has the optional field `architecture`, which `github-issue` `references/create-from-plan.md` writes into the Feature as `## Architecture`; a PBI that adds code gets a `Design:` line (`references/slicing.md` `## Design`, a gap when missing at size M); which test covers what is owned by `implementation` `references/test-quality.md`, the planner only says how a plan states it; `refine <nr>` checks readiness. With `governance.specMap` and a capability spec, behavior criteria are scenario criteria (added, changed or removed).
- `planner` imports from `deliver/scripts/` only `write-access.mts` and `gates/result.mts`.
- `skills-manage`: installs and updates skill groups, and reports the `metadata.requires` an install lacks.

`skills-manage` uses `github` and `shared`; stack groups are installed per project. `vault`, `school` and `teacher` (no groups here) are external for it: it installs only `vault-setup` from GravionLabs/nixe, unpinned, and points to `/vault-setup <profile>`.

## Across skills

The public overview from Objective to release is `site/delivery/model.md`; keep it true to these skills.

Milestones (ADR 0010): PBIs and Bugs are never assigned by `planner`; they count towards their Feature.
