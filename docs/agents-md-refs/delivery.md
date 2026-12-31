# Group `delivery`

What a skill does is in its `SKILL.md`. The loop has a file of its own (`AGENTS.md`).

## Skills

- `planner`: the shared plan core is in `SKILL.md`, each mode loads one reference file. It imports from `deliver/scripts/` only `write-access.mts` and `gates/result.mts`.
- `skills-manage` installs only `vault-setup` from GravionLabs/nixe, unpinned; `vault`, `school` and `teacher` are external for it.

## Across skills

The public overview from Objective to release is `site/delivery/model.md`; keep it true to these skills.

Change the `Directory:` line of `handoff` and the session-start hook of `context-statusline` together.

Milestones (ADR 0010): PBIs and Bugs are never assigned by `planner`; they count towards their Feature.
