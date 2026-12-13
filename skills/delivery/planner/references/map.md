# Charting a decision map

Adapted from the `wayfinder` skill of [mattpocock/skills](https://github.com/mattpocock/skills) at commit `fe3b143` (MIT License, Copyright (c) Matt Pocock), reworded. No dependency on that repository.

The body sections of a map, the decision PBI, its type labels and the refer-by-name rule are in `github-issue` `references/decision-map.md`; load it first.

## Chart

`chart <nr>` (also `<owner/repo#nr>`) is the step before planning when the way to the goal is not known yet.

### Limits

- Interactive only. Called without a person (a workflow subagent): return a plan (`plan-schema.md`) with `status: "fail"`, `items: []` and the summary `chart needs a person`.
- Objective or Epic only (level as in `SKILL.md`, `## Output level`). Any other level: stop with one line that names `planner <nr>`.
- No fog means no map.
- Nothing is created before the user approves it.
- Chart resolves nothing: one session charts, it answers no decision and writes no product code.

### Steps

1. Read the issue and all its children and explore the code as in `SKILL.md`, `## Steps` 1 to 4. Facts are looked up, not asked.
2. Name the Destination with `grill-me` (an Objective: its `## Outcome` is the first proposal). It is settled before any decision PBI exists.
3. Grill again, breadth-first: collect the open decisions across the whole effort instead of going deep on one. No open decision and no fog: stop, write nothing, say that no map is needed and name `planner <nr>`.
4. Write the four map sections into the body and keep the existing sections: Destination, an empty Decisions so far, the fog under Not yet specified, Out of scope. Write the whole new body with `gh api -X PATCH repos/<owner/repo>/issues/<nr> -F body=@<file>`.
5. Build the decision PBIs as a plan (`plan-schema.md`, `level: "pbi"`): title `docs: decide <topic>`; body the `Parent …` line and `## Question`; `labels` `needs-decision` and one `decision:<type>`; `blocked_by` among them; `size: "S"`, `tier: "standard"`, `files: []`, `skills: []`. An Objective: `parent_repo` and every `repo` are its repository. Only questions that can be stated precisely now; the rest stays fog. The protected-path check gives only a warning for this plan (no files), which is expected for decision PBIs. Show them by title with type and blockers; the user approves which are created.
6. Create the approved ones with `github-issue` `references/create-from-plan.md` (blocked-by links in its second pass). An Objective: in the repository of the Objective.
7. Stop: name the frontier by title and the next command `planner work <nr>`.
