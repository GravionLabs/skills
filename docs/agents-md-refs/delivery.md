# Group `delivery`

What each skill does and the constraints of the group. Read before changing any skill of this group (or adding one). The loop has a file of its own (`AGENTS.md`).

## Skills

- `deliver`: delivers one PBI or Bug as a pull request, never merges it; holds `deliver-loop`. With `governance.specMap` its converge step (`references/converge.md`) checks each scenario of the issue's spec delta (spec, code, green test) before the pull request.
- `deliver-review`: reviews a pull request of the loop and returns the verdict; never pushes. Its UI rules are in `references/rubric.md`, loaded only for the file patterns `SKILL.md` names (#1598).
- `grill-me`: interviews the user until no decision is left open.
- `handoff`: writes the session as a handoff file for another session; its `Directory:` line is read by the session-start hook of `context-statusline`.
- `host-poimen`: maps the host verbs `start-worker` and `wait-any` to poimen.
- `planner`: plans an issue one level down (the shared plan core is in `SKILL.md`, each mode has one reference file it loads); a Feature plan has the optional field `architecture`, which `github-issue` `references/create-from-plan.md` writes into the Feature as `## Architecture`; a PBI that adds code gets a `Design:` line (`references/slicing.md` `## Design`, a gap when missing at size M); which test covers what is owned by `implementation` `references/test-quality.md`, the planner only says how a plan states it; `refine <nr>` checks readiness; `chart <nr>` charts a foggy Objective or Epic as a decision map and `work <map> [<decision>]` resolves one decision PBI of it per session (`references/map.md`). The hand-off: `planner <nr>` plans a map into Features only when it is cleared; its decision PBIs are not planned children (`references/map.md` `## Hand-off`). With `governance.specMap` and a capability spec, behavior criteria are scenario criteria (added, changed or removed). `scripts/map.mts` reads the frontier of a decision map (through `pinax` when installed) and records a resolution (`test/skills/delivery/planner-map.test.ts`).
- `poimen-setup`: user-invoked; adds the runner `deliver-loop` and our labels to the user's poimen settings. `scripts/setup.mts` holds copies of poimen's default labels and the smallest poimen version (`MIN_VERSION`): a change of the defaults or of `runners` in poimen needs a change here. `scripts/jsonc-edit.mts` edits the text, so comments stay; never serialize the whole file.
- `retro`: retrospective of runs and milestones; files lesson and PBI drafts. Of a run it reads the `deliver@3` events and GitHub, never a run folder, and it renders the run report (`scripts/run-report.mts`). `scripts/skill-audit.mts` compares loaded and expected skills without a run; each agent client has one log reader in `scripts/harness/`, the expectation is only in `scripts/skill-chain.mts`. `planner` and `retro` import from `deliver/scripts/` only `event-dir.mts`, `write-access.mts`, `gates/result.mts` and (`retro` alone) `skill-path.mts`.
- `roadmap`: assigns open Features to `M<nnn>` milestones after approval. A decision PBI of a map (`decision:<type>`) is not unplanned work: not in `later`, adds nothing to a row, only counted on its parent's `where` row.
- `skills-manage`: installs and updates skill groups, and reports the `metadata.requires` an install lacks.

`skills-manage` uses `github` and `shared`; stack groups are installed per project. `vault`, `school` and `teacher` (no groups here) are external for it: it installs only `vault-setup` from GravionLabs/nixe, unpinned, and points to `/vault-setup <profile>`.

## Across skills

The public overview from Objective to release is `site/delivery/model.md`; keep it true to these skills.

Change both sides together:

- The events of the loop (`deliver@3`, `deliver/scripts/loop/main.mts`: `run.started`, `task.*`, `step.*` of `work-<n>` and `review-<n>`, `deliver.session`) and their reader `retro/scripts/run-numbers.mts`.
- The milestone retro marker or its `loop review:` row and `retro/scripts/objective.mts`.
- The checklist of `retro/references/post.md` and `retro/scripts/file-drafts.mts`.
- The Feature rule of the retro comment: `retro/scripts/post-comment.mts`.

Milestones (ADR 0010): PBIs and Bugs are never assigned by `planner` or `roadmap`; they count towards their Feature.
