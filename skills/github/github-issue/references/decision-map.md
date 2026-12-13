# Decision maps and decision PBIs

Adapted from the `wayfinder` skill of [mattpocock/skills](https://github.com/mattpocock/skills) at commit `fe3b143` (MIT License, Copyright (c) Matt Pocock), reworded. No dependency on that repository.

A decision map charts the way to a destination whose open questions are not all answered yet. `planner chart` writes it, `planner work` resolves its questions one by one.

## The map

The map is the Objective or Epic itself, recognised by its `## Destination` section alone (no label). `chart` adds four sections to its body and keeps every existing section.

| Section                | Content                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `## Destination`       | What is true or decided when the map is cleared; one or two lines.                                             |
| `## Decisions so far`  | One line per closed decision PBI: `- [<title>](<url>): <one-line gist>`. The detail stays in the decision PBI. |
| `## Not yet specified` | The fog: questions in scope that cannot be stated sharply yet. Never pre-sliced into issue-sized pieces.       |
| `## Out of scope`      | Work ruled beyond the Destination. An existing out-of-scope list of the body is moved here, not duplicated.    |

## Fog or decision PBI

A question that can be stated precisely now is a decision PBI, also when it is blocked; otherwise it stays fog. A patch of fog that becomes a decision PBI is removed from `## Not yet specified`.

## Decision PBI

- A native sub-issue of the map (`sub-issues.md`).
- Title: `[PBI] docs: decide <topic>`.
- Labels: `pbi`, `needs-decision` and exactly one type label (below). The prefix `decision:` keeps the type apart from the level labels (`task` is a legacy level).
- Body: `Parent Epic: #N` (or `Parent Objective: <owner/repo>#N`) and `## Question`.
- No `Tier:` line, no `## Risk`, no size, no milestone: it is never delivered.
- Order is a native blocked-by link (`sub-issues.md`, "Blocked-by links").

## Types

| Label                | What it is                                   | Who resolves it                       |
| -------------------- | -------------------------------------------- | ------------------------------------- |
| `decision:research`  | A fact from outside the working directory    | The agent alone                       |
| `decision:prototype` | A question a throwaway build answers         | With a person, through `prototype`    |
| `decision:grilling`  | A conversation about the choice; the default | With a person, through `grill-me`     |
| `decision:task`      | Manual work that unblocks a decision         | Whoever can do it; never product work |

## Claim

The assignee is the claim. The frontier is every open decision PBI without assignee and without open blocker.

## Resolution

1. Write the answer as a comment on the decision PBI.
2. Close the issue (comment first, `SKILL.md`, "Shared constraints").
3. Add one line to `## Decisions so far` of the map.

A decision PBI that turns out to lie beyond the Destination is closed and gets one line under `## Out of scope` instead.

## Refer by name

In everything a person reads (the reply, `## Decisions so far`, `## Out of scope`) name an issue by its title, with the link inside the name, never by a bare number.

## With `governance`

A decision that also meets the rules of `decisions.md` keeps its ADR criterion; the map adds nothing to that file.
