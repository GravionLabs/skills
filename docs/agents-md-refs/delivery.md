# Group `delivery`

What each skill does and the constraints of the group. Read before changing any skill of this group (or adding one). The loop and the leaf flow have files of their own (`AGENTS.md`).

## Skills

- `deliver`: delivers one PBI or Bug as a pull request, never merges it; holds `deliver-loop`, the gates, the leaf flow and `gate-drill.mts` (seeded pull requests in a sandbox that every gate must refuse; a person runs it before a release). With `governance.specMap` its converge step (`references/converge.md`) checks each scenario of the issue's spec delta (spec, code, green test) before the pull request.
- `deliver-review`: reviews a pull request of the loop and writes the verdict; never pushes. Its UI rules are in `references/rubric.md`, loaded only for the file patterns `SKILL.md` names (#1598).
- `deliver-triage`: judges one attention case of an Objective run and writes one action; changes nothing on the tracker.
- `grill-me`: interviews the user until no decision is left open.
- `handoff`: writes the session as a handoff file for another session; its `Directory:` line is read by the session-start hook of `context-statusline`.
- `host-poimen`: maps the host verbs `start-worker` and `wait-any` to poimen.
- `planner`: plans an issue one level down (the shared plan core is in `SKILL.md`, each mode has one reference file it loads); `refine <nr>` checks readiness; `chart <nr>` charts a foggy Objective or Epic as a decision map and `work <map> [<decision>]` resolves one decision PBI of it per session (`references/map.md`). The hand-off: `planner <nr>` plans a map into Features only when it is cleared; its decision PBIs are not planned children (`references/map.md` `## Hand-off`). With `governance.specMap` and a capability spec, behavior criteria are scenario criteria (added, changed or removed). `scripts/map.mts` reads the frontier of a decision map and records a resolution (`test/skills/delivery/planner-map.test.ts`).
- `retro`: retrospective of runs and milestones; files lesson and PBI drafts.
- `roadmap`: assigns open Features to `M<nnn>` milestones after approval. A decision PBI of a map (`decision:<type>`) is not unplanned work: not in `later`, adds nothing to a row, only counted on its parent's `where` row.
- `skills-manage`: installs and updates skill groups, and reports the `metadata.requires` an install lacks.

`skills-manage` uses `github` and `shared`; stack groups are installed per project. `vault`, `school` and `teacher` (no groups here) are external for it: it installs only `vault-setup` from GravionLabs/nixe, unpinned, and points to `/vault-setup <profile>`.

## Across skills

The public overview from Objective to release is `site/delivery/model.md`; keep it true to these skills.

Change both sides together:

- `planner/scripts/check-protected.mts` uses the rules of `deliver/scripts/protected-paths.mts`.
- `deliver-triage` actions and `parseTriage` (`deliver/scripts/triage.mts`; anything else becomes `needs-owner`).
- The shape of `results.jsonl` or the verdict file and `retro/scripts/run-metrics.mts`.
- The run events `step.started` and `deliver.session` and `retro/scripts/transcript-audit.mts`, which reads them.
- The path rules of the run data: `deliver/scripts/state-dir.mts` and their copy in `retro/scripts/run-folders.mts`.
- The events `deliver.merged` and `deliver.handover`, the review mark (`reviewMarks`) and the protected-path judgement of the guard, and `retro/scripts/merged-audit.mts`.
- The milestone retro marker or its `loop review:` row and `retro/scripts/objective.mts` (which also parses like `deliver/scripts/objective.mts`).
- The checklist of `retro/references/post.md` and `retro/scripts/file-drafts.mts`.
- The Feature rule of the retro comment: `retro/scripts/post-comment.mts` and `Tracker.hasRetroFeature`.

The ready gate (`deliver.requireReady`) has one exception: the Bug of a red base that `reportBaseRed` filed or reused in this run (ADR 0025); never widen it to the marker alone.

Repeats after HTTP 5xx or a network error (#1617) are for reading `gh` calls (`isRead`, `tracker/github.mts`) and the token request only, never for a write: a repeat could act twice.

Milestones (ADR 0010): PBIs and Bugs are never assigned by `planner` or `roadmap`; they count towards their Feature.
