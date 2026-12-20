# Charting and working a decision map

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
5. Build the decision PBIs as a plan (`plan-schema.md`, `level: "pbi"`): title `docs: decide <topic>`; body the `Parent …` line and `## Question`; `labels` `needs-decision` and one `decision:<type>`; `blocked_by` among them; `size: "S"`, `tier: "standard"`, `files: []`, `skills: []`. An Objective: `parent_repo` and every `repo` are its repository. Only questions that can be stated precisely now; the rest stays fog. Show them by title with type and blockers; the user approves which are created.
6. Create the approved ones with `github-issue` `references/create-from-plan.md` (blocked-by links in its second pass). An Objective: in the repository of the Objective.
7. Stop: name the frontier by title and the next command `planner work <nr>`.

## Work

`work <map> [<decision>]` (also `<owner/repo#nr>`: pass `--repo <owner/repo>` to `map.mts` and `gh`) resolves one decision PBI and records its answer.

### Rules

- Without a person (a workflow subagent) only `decision:research` and a `decision:task` the agent can do alone are resolved. Any other type is left unclaimed and named in the reply.
- The reply and every map line name issues by title (`github-issue` `references/decision-map.md`).
- `refine <nr>` of an issue with a `decision:<type>` label changes nothing and answers with one line that names `planner work <map> <nr>`.
- No product code: working a map answers decisions, it builds no part of the product.

### Steps

1. Load the map at low resolution: `node <skill-dir>/scripts/map.mts frontier <map>` and the map body, not every decision PBI. `frontier` reads through the local copy of `pinax` 0.14.0 or newer when it is on `PATH`, else through `gh`; nothing to configure.
2. Choose the decision the user named, else the first of the frontier. Claim it before any work: `gh issue edit <nr> --add-assignee @me`. An empty frontier with open decisions: name what blocks them or who holds them, and stop.
3. Resolve by the type label, never by guessing from the body:
   - `decision:research`: a subagent with a fresh context (Claude Code built-in `Explore` or a general agent with web access, OpenCode `task`, VS Code Copilot `runSubagent`) reads the sources outside the working directory and returns the fact with its sources. Needs no person. Longer material is linked, not pasted; no branch.
   - `decision:prototype`: load `prototype`. The person picks the variant, the agent never does. The verdict is the answer, the `prototype/<name>` branch is linked.
   - `decision:grilling`: load `grill-me` on the decision PBI (`--docs` when `GLOSSARY.md` exists). The agent never answers its own questions.
   - `decision:task`: do the manual work when the agent can, else hand the person an exact checklist. The answer records what was done and the facts later decisions need. A task that builds a part of the product is mis-typed: stop and say so.
4. Record: write the answer to a file and run `node <skill-dir>/scripts/map.mts resolve <map> <decision> --answer-file <file> --gist <one line>`.
5. Update the map:
   - Create the decision PBIs the answer made sharp (`github-issue` `references/create-from-plan.md`, after approval) and remove that text from `## Not yet specified`.
   - A decision that lies beyond the Destination is ruled out: add `--out-of-scope` to the `resolve` of step 4.
   - Close the decision PBIs the answer made void, with a comment that names the answer.
6. Stop after one decision per session. Exception: all open `decision:research` PBIs of the frontier may run in one session, one subagent each, each claimed first.
7. `cleared` (no open decision, no fog): say so and name the hand-off `planner <nr>`. Never continue into planning or code in the same session.

## Hand-off

`planner <nr>` plans a cleared map into Features. A map is an Objective or Epic whose body has `## Destination` (no label needed); every other issue is planned as before.

- Children with a `decision:<type>` label are decisions, not planned work: leave them out of the list of existing children (`SKILL.md`, `## Steps` 3). They are never re-planned and never counted as Features.
- Check before planning: `node <skill-dir>/scripts/map.mts frontier <nr>` (with `--repo <owner/repo>` for another repository) reports `cleared`.
- Not cleared (open decision PBIs or text under `## Not yet specified`): no plan.
  - Interactive: stop, name the open decisions by title (only fog left: say so) and offer `planner work <nr>`.
  - Non-interactive: return a plan (`plan-schema.md`) with `status: "fail"`, `items: []` and a summary that names the count of open decisions.
- Cleared: plan as usual, with the map as input:
  - `## Decisions so far`: every line is a decision already made. The linked decision PBI holds the detail; read it when an item depends on it. None of them becomes an entry of `questions[]`.
  - `## Out of scope` bounds the plan: no item covers it.
  - The Destination is the outcome the Features must reach together.
  - Each Feature body names the decisions it rests on under `## Decisions`, by title with link.
- `refine <nr>` of a map: the `## Epic` or `## Objective` list of `ready.md` applies to its Features only. An open decision PBI is reported as a gap (`not cleared`), not as a missing Feature; offer `planner work <nr>`, not a plan.
