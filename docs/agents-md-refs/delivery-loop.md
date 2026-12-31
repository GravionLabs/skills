# `deliver-loop` and `host-<host>`

Traps and decisions of the loop (`skills/delivery/deliver/scripts/`, ADR 0029) and of the host adapters. Command line, states, settings and ends: `references/loop.md` of `deliver`; each script's header says what it holds.

- `deliver-loop` is the one executor for an issue, a Feature and a milestone. There is no lead skill (ADR 0023) and no second executor; do not bring one back.
- Scripts run on Node with type stripping, without a build and without npm dependencies in the installed skill.
- No mark or comment authorizes a merge (ADR 0013); only the loop writes `agent:*` labels.
- Auto-merge (#1834) only with required checks on the base: without them GitHub merges at once.
- A new route of `ghCaller` (`loop/github.mts`) whose path holds a name (ref, tag, label, login) goes into `NAMED`, or the name ends up in a key.
- A new field of an event (`deliver@3`) goes under `deliver` and into `schema/deliver-profile-3.schema.json`.
- Models, tiers and effort: roles and defaults are in `resolve-model.mts`, `config.schema.json` and `site/usage/project-config.md`; change all.
- A host adapter maps verbs only (ADR 0012, ADR 0015).
