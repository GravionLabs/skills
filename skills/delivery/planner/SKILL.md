---
name: planner
description: 'Plan an issue one level down with blockers and sizes, grill the open decisions, create the issues; refine <nr> checks readiness. Use for "plan issue #N" or "refine #N".'
metadata:
  requires: deliver, implementation, lessons
---

Planning only: no source edits. The steps below ask nothing (open decisions go into `questions[]`, see `references/questions.md`); the plan is the reply.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

## Modes

- **Non-interactive plan** (a workflow subagent): no questions, no issue creation; return the plan with `questions[]` as data, the caller decides.
- **Interactive plan** (a user session): before you plan, read [references/interactive.md](references/interactive.md).
- **`refine <nr>`**: before you start, read [references/ready.md](references/ready.md).
- **`refine --check <nr…> --result <file>`**: read-only readiness check; before you start, read [references/check.md](references/check.md) and [references/ready.md](references/ready.md).

## Reading an issue

`refine` and `refine --check` start with this:

- Read the issue and its children (`gh issue view <nr> --json title,body,labels,comments`; sub-issues as in `## Steps` 3). Explore the code it names; facts are not asked.

## Depth (exploration budget)

Pick from the request ("quick plan", "deep planning") or default to **standard**.

| Depth    | Exploration                                               |
| -------- | --------------------------------------------------------- |
| quick    | ~5 key files                                              |
| standard | Grep/glob/read affected and related code                  |
| deep     | Standard + call sites, tests, docs of every affected area |

## Output level

The input type decides it (`labels`, else title prefix `[Objective]`/`[Epic]`/`[Feature]`/`[PBI]`/`[Bug]`):

- **Objective**: Features in the target repos: each item has `repo` (`owner/repo`, same owner, from `## Affected repos`) and `requires[]` from the Objective's `Requires:` lines that concern it; `parent_repo` is its repository. Open decisions (repo, order) go into `questions[]` for `grill-me`.
- **Epic**: Features.
- **Feature**: PBIs.
- **PBI or bug**: none when it fits one session: `items: []`, the summary says `refine <nr>`. Too big (size L or more than one session) → a split into sibling PBIs under the same Feature (level `pbi`).
- **Description only**: internal steps (level `pbi`), no issues are created.

In a split, `p1` becomes the planned issue (title and body replaced) and the other items are created as sibling `[PBI]`s (`github-issue` `references/create-from-plan.md`).

## Steps

1. Resolve owner/repo from `git remote get-url origin` (SSH or HTTPS). Never ask the user. An input `<owner/repo#nr>` (an Objective in another repository) names its repository: read it with `--repo <owner/repo>` and explore the target repositories read-only (`gh api repos/<owner/repo>/contents/…`, a local clone when one exists).
2. Load `detect-techstack`; keep the JSON. Then the lessons of the role, from the project root: `pwsh <skill-dir>/scripts/Get-Lessons.ps1 -Role planner -Lang <langs>` (`<langs>`: the report's languages, comma-separated; `<skill-dir>`: the installed `lessons` skill, whose `## Use` applies to the output). `lessons` not installed: go on without a note.
3. Read the input: `gh issue view <nr> --json title,body,labels`, or the description. Read ALL children, open and closed, with `gh api --paginate repos/{owner}/{repo}/issues/<nr>/sub_issues --jq '.[]|{number,state,title,labels:[.labels[].name]}'`; they count as existing and are never re-planned. Plan only what is missing. A PBI or Bug input: also read its parent Feature's children (`Parent Feature: #N`), so a split duplicates no sibling.
4. Explore per the depth with a subagent per affected area, given file budget and question; keep only its ≤ 300-word summaries. Without subagents, explore inline under the same budget.
5. Slice per `references/slicing.md` (`## Architecture` for a Feature; `## Test seams`: `seam`, `Tests:`; `Touches:`/`Design:`, `plan-schema.md`). Per item set `blocked_by`, `size` (S/M/L), `tier` (`## Tiers` of `references/plan-schema.md`) and `files` (every file it changes; for a PBI that installs, updates or syncs skills read `references/installer-files.md`). Every `pbi` body gets a `## Risk` section (`references/risk.md`: what could break and for whom, `Level: <level>.`). Items whose files or exploration summary show background/async work, persistence or a state machine get an `## Invariants` section per `references/invariants.md` (load it only then). With `governance` in `.agents/config.json`: also `references/governance.md` (decision PBIs, spec criteria).
   `GLOSSARY.md` at the repository root exists: read it and use its terms in titles and bodies (never a term listed under `_Avoid_`); absent: no note, no suggestion to create it.
6. Collect open decisions as `questions[]` per `references/questions.md`; resolve what the repo answers yourself.
7. List what you took as given without asking as `assumptions[]`; build the plan per `references/plan-schema.md`.

## Return

The plan JSON per `references/plan-schema.md`, then a summary of ≤ 10 lines: input type and level, item count by size, the first unblocked item, open questions (id and one line each).

## Rules

- Bodies are implementable without re-exploring: exact files and symbols, where tests go, what is out of scope.
