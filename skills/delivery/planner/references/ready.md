# refine: the definition of ready per level

`refine <nr>` makes no plan and creates no issue except an approved split. It checks the issue against the list of its level. A point is met when the body (or, for children, the sub-issues) states it concretely; only the missing points go to `grill-me`. Facts the code answers are looked up, not asked.

Milestone points follow [ADR 0010](https://github.com/GravionLabs/skills/blob/main/docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md) (`github-milestone`, "The milestone rule").

## Steps of refine

1. Read the issue per `SKILL.md` `## Reading an issue`.
2. Check the list of its level; only collect gaps. With `governance` in `.agents/config.json`: also `references/governance.md` for the ADR and spec gaps.
3. An Epic or Feature without children: offer the interactive plan instead of only grilling. A PBI of size L: propose the split into sibling PBIs (`SKILL.md` `## Output level`), created only after approval.
4. Load `grill-me` with the gaps only. Update the body with the decisions (`## Decisions`) and the sharpened criteria and notes via `gh api -X PATCH repos/{owner}/{repo}/issues/<nr> -F body=@file`.
5. Labels: open decision left → add `needs-decision` and post the question as a comment (create a missing label with `gh label create`). A gap: `ready` removed, nothing else deleted. `ready` and a hold label never stay together.
6. Set `ready` only as `## Ready summary` says.

Any edit voids a ready mark: where nobody can answer the summary (non-interactive, `refine M<nnn>`), a body whose mark is valid (`ready-mark.mts verify` passes) stays unchanged.

## Objective

`refine <owner/repo#nr>` of an `[Objective]` (`github-issue` `references/objectives.md`), read with `--repo`; the children and the pins of every affected repository are read read-only (`SKILL.md` `## Steps` 1). The answers go under `## Decisions` of the Objective body.

- Outcome present (`## Outcome`).
- Every repository of `## Affected repos` has at least one child (Feature or Epic) as sub-issue.
- Acceptance criteria present as a checklist a human verifies.
- No implementation details in the body.
- Every child issue that pulls in a pin (`SOURCE.txt`, a tag in a dependency) has a `Requires: <owner>/<repo>#<feature>` or `Requires: <owner>/<repo>@<milestone> released|rc` edge, in the child or in the Objective's `## Requires` (a code dependency stays a native `blocked-by` link). A pin without an edge is a gap.
- No milestone on the Objective.

## Epic

- Outcome: what is true when the Epic is done.
- Scope and out of scope.
- Features as sub-issues.

## Feature

- Goal.
- Acceptance criteria, testable.
- PBIs as sub-issues with blocked-by links.
- Milestone: the release it is planned for, or none.

## PBI

A PBI labeled `flow:research` or `flow:review` is checked against `## Research and review` instead of this list.

- Milestone as `github-milestone`, "The milestone rule", says.
- Testable acceptance criteria.
- `## Current behavior` and `## Desired behavior`, stated as behavior (not as steps).
- Files and symbols named, never line numbers (the body must stay valid while the code moves).
- Where the tests go: a `Tests:` line naming the public interface and the behavior its unit tests cover, then each integration test with what only it can show, or `no integration test` (`slicing.md`, "Test seams"). An older line `Tests: <seam>` meets the point.
- `## Out of scope`.
- Size S or M (size L: split, `## Steps of refine` 3).
- A `## Risk` section with `Level: low|medium|high.` and a reason; without it the item is not ready: `refine` assesses it per `risk.md` and puts the level to the person with the gaps, `refine --check` reports it as a question.
- A `Tier: <tier> — <reason>` line.
- A `Touches: <path>, <dir>/, …` line (`plan-schema.md`), shared registration files included. A missing line is a gap; `refine --check` reports it.
- A `Design:` line where `slicing.md`, "Design" asks for one. Missing at size M or L it is a gap; at size S, or when the item has a valid ready mark, it is a hint and the item stays ready.

`refine` adds a missing `Tier:`, `Touches:` or `Design:` line from the code (the files of the change and how the last comparable change was made), asks no question for it and lists it in the report; a `Design:` line it added is also shown in the ready summary. An existing line is never changed, except that a new file of `Design:` is appended to `Touches:`. A refactoring item it needs is proposed like a split.

## Bug

All PBI points (no milestone included), plus repro steps or a failing test to write first.

## Research and review

A PBI labeled `flow:research` or `flow:review` asks for a report and changes no file (`prepare-issue`). No `Touches:`, `Design:`, `Tests:`, `Size`, `Tier:` or `## Risk` is asked for, and `refine` adds none, also in `refine M<nnn>`.

- Milestone as in `## PBI`.
- The subject: research `## Question`; review `## Application` with `Repository:` and `Commit:`, and `## How it is started`.
- The scope, what is looked at and what is not: `## Scope`; research also `## What is known` and `## Sources`; review also `## Checklists`.
- The report: research `## Form of the answer`; review `## Severity scale` and `## Report`.
- A line `Cost limit: <amount> USD`, the amount above 0.

## Milestone

`refine M<nnn>`: read the open PBIs and Bugs of the milestone (`github-milestone` `Get-Milestones.ps1 -Mode issues`). Per item without a `Tier:` line add `Tier: <tier> — <reason>` (`## Tiers` of `plan-schema.md`; without a clear match the size fallback: S fast, M standard, L strong), then report `#<nr> Tier: <tier> — <reason>` for each changed item and `unchanged` for the rest. A missing `Design:` line is added and reported the same way (`## PBI`), but not to an item with a valid ready mark.

## Ready mark

A PBI or Bug that passes its list, has no open decision and was accepted by the owner gets the mark (#1370): the label `ready` and one marker comment with the hash of the body.

- Set and check the mark only with `node <skill-dir>/scripts/ready-mark.mts set|verify <nr>`; the hash is never computed by the model. Any edit of the body, also of the accepted risk, voids the mark.
- Who may set it: `refine`, only after the owner's answer (`## Ready summary`), or the owner by hand. A label without a matching marker counts as not ready.
- Not marked: Objectives, Epics, Features. Reader: the loop of `deliver`, which starts only an issue with a valid mark.

## Ready summary

`ready` is set by the owner's answer, never by `refine` alone: the answer is the acceptance of scope, decisions and risks ([ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)).

- Scope: `refine` of a Feature, an Epic or a milestone checks every open leaf (PBI, Bug) as before, then shows **one summary**; `refine <nr>` of a single PBI or Bug shows the same summary for that one leaf.
- Per leaf that passes: id, title, and `Level:` with the cause sentence of its `## Risk`; also the `Design:` line when this refinement added it.
- Leaves that fail are listed below with their gaps and get no `ready`.
- One question: **all**, **these** (a list of ids) or **none**. `ready-mark.mts set <nr>` runs for the chosen leaves only; none sets nothing. Run it after the last body edit, since any edit voids the mark.
- No answer, no mark: the non-interactive mode (a workflow subagent) returns the summary as one `questions[]` entry (options `all`, `these`, `none`; recommended `none`; `blocks` the leaf ids) and writes no label and no marker.
