# plan.json

The only output contract of `planner`: one JSON object, returned to the caller, who creates the issues from it. Its structure is `schema/plan.schema.json` (JSON Schema draft 2020-12): the required fields, the allowed values, the forms of ids and references. Read it for those; this file holds what the schema does not say.

```json
{
  "phase": "plan",
  "status": "ok",
  "parent_issue": 179,
  "input_type": "feature",
  "level": "pbi",
  "depth": "standard",
  "architecture": "The rules live in src/plan/, which imports no I/O; the command reads and writes the files. Integration test: one run of the command.",
  "items": [
    {
      "id": "p1",
      "title": "feat: add plan schema reference",
      "body": "Parent Feature: #179\n\n## Overview\n...\n\n## Current behavior\n...\n\n## Desired behavior\n...\n\n## Acceptance Criteria\n- [ ] ...\n\n## Out of scope\n...",
      "size": "S",
      "tier": "standard",
      "blocked_by": [],
      "files": ["skills/x/y/SKILL.md"],
      "skills": ["ts-implementation"]
    }
  ],
  "questions": [
    {
      "id": "q1",
      "question": "Drop the legacy flag now or keep it one release?",
      "options": ["drop now", "keep one release"],
      "recommended": "keep one release",
      "why": "Consumers pin the old flag; dropping it now breaks them with no gain.",
      "blocks": ["p1"]
    }
  ],
  "assumptions": ["The legacy flag is read by no package in this repository."],
  "summary": "≤120 chars; names the first unblocked item"
}
```

## Fields

- `status`: with `fail` the reason goes in `summary`.
- `parent_issue`: number of the planned issue, `null` for a description.
- `parent_repo`: `owner/repo` of `parent_issue` when it lives in another repository (an `objective` plan: the Objective repository); omitted otherwise.
- `architecture`: a plan of a Feature (`input_type` `feature`) always has it, other plans omit it (`slicing.md`, "Architecture").
- `items[].title`: summary without level prefix: the capability for `feature`, `feat: …` / `fix: …` / `refactor: …` for `pbi`; the caller adds `[Feature] ` or `[PBI] ` by `level`.
- `items[].body`: the first line is `Parent Epic: #N` / `Parent Feature: #N` / `Parent Objective: <owner/repo>#N` (for `feature` and `pbi` from a feature: `parent_issue`; from an objective: `parent_repo`#`parent_issue`, then one `Requires:` line per `requires[]` entry; for a split of a pbi or bug: the planned issue's parent Feature, none when it has no parent), followed by the sections of the matching issue template (see the `github-issue` skill). A `pbi` body meets the PBI list of `ready.md`.
- `Touches:` in the body: one line `Touches: <path>, <dir>/, …` in the Technical notes: the files or directories the item changes, planned new files and shared registration files included (command or route lists, ratchet baselines, generated indexes, reference docs). Find them in the last comparable change (`git log` of a sibling feature).
- `Design:` in the body: one line for an item that adds code (`slicing.md`, "Design").
- `items[].tier`: chosen per `## Tiers`; the item body states `Tier: <tier> — <reason>`.
- `items[].blocked_by`: plan ids, numbers of existing issues in the item's repository, or `owner/repo#n` for an issue of another repository; `[]` when free.
- `items[].repo`: the repository the item is created in; omitted means the repository of the plan.
- `items[].requires[]`: release prerequisites (`github-issue` `references/objectives.md`); each becomes a `Requires:` line of the body. Code dependencies stay in `blocked_by`.
- `items[].seam`: the public interface the unit tests of the item go through; the body states it in its `Tests: <seam>` line (`slicing.md`, "Test seams").
- `items[].skills`: the `<lang>-implementation` names from `detect-techstack`.
- `items[].labels`: extra labels of the created issue: `checked` (the item passed the ready check: no `needs-refinement`, `create-from-plan.md`) and `interactive` (`github-issue` `## Issue Types`).
- `assumptions[]`: what the plan takes as given where the repo and the request leave it open and no question is worth asking; `[]` when none.
- `summary`: names the first unblocked item.
- `questions[]`: only decisions the repo cannot answer; the fields are in `questions.md`.

## Validity

What the schema cannot check:

- Ids are unique. Every plan id in `blocked_by` and every id in `blocks` resolves to an item. `blocked_by` has no cycles and no self-reference.
- Same owner: every `items[].repo`, every repository in `blocked_by` and `requires[]`, and `parent_repo` share one owner.
- `recommended` is one of `options`.
- A plan has no issue numbers of its own: the caller creates the issues from it.

## Tiers

- `fast`: size S and only one of: docs, tests for existing behavior, lint or format fixes, config or dependency bumps without code changes, a UI change of text, style or layout in at most two files.
- `strong`: size L, an architecture change across packages, crates or modules (a new or changed public interface used by another package), security-relevant code, persistence or a state machine.
- `standard`: everything else, including a change that touches several packages without changing an interface between them.

The tier carries no model id; the runner maps it.
