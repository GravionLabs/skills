# Group `delivery`

What a skill does is in its `SKILL.md`. The loop has a file of its own (`AGENTS.md`).

## Skills

- `planner`: the shared plan core is in `SKILL.md`, each mode loads one reference file. `chart <nr>` and `work <map> [<decision>]` share `references/map.md`; a map is planned into Features only when it is cleared (`references/map.md` `## Hand-off`).
- `poimen-setup`: `scripts/setup.mts` holds copies of poimen's default labels and the smallest poimen version (`MIN_VERSION`): a change of the defaults or of `runners` in poimen needs a change here. `scripts/jsonc-edit.mts` edits the text, so comments stay; never serialize the whole file.
- `retro` reads the `deliver@3` events and GitHub, never a run folder. `planner` and `retro` import from `deliver/scripts/` only `event-dir.mts`, `write-access.mts`, `gates/result.mts` and (`retro` alone) `skill-path.mts`.
- `skills-manage` installs only `vault-setup` from GravionLabs/nixe, unpinned; `vault`, `school` and `teacher` are external for it.

## Across skills

The public overview from Objective to release is `site/delivery/model.md`; keep it true to these skills.

Change both sides together:

- The events of the loop (`deliver@3`, `deliver/scripts/loop/main.mts`: `run.started`, `task.*`, `step.*` of `work-<n>` and `review-<n>`, `deliver.session`) and their reader `retro/scripts/run-numbers.mts`.
- The milestone retro marker or its `loop review:` row and `retro/scripts/objective.mts`.
- The checklist of `retro/references/post.md` and `retro/scripts/file-drafts.mts`.
- The `Directory:` line of `handoff` and the session-start hook of `context-statusline`.
- The Feature rule of the retro comment: `retro/scripts/post-comment.mts`.

Milestones (ADR 0010): PBIs and Bugs are never assigned by `planner` or `roadmap`; they count towards their Feature.
