# Definition of ready per level

`refine <nr>` checks the issue against the list of its level. A point is met when the body (or, for children, the sub-issues) states it concretely; only the missing points go to `grill-me`. Facts the code answers are looked up, not asked.

with `governance`: also `references/governance.md`

Milestone points follow [ADR 0010](https://github.com/GravionLabs/skills/blob/main/docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md) (`github-issue` `references/milestones.md`).

## Objective

`refine <owner/repo#nr>` of an `[Objective]` (`github-issue` `references/objectives.md`); the children are read across the affected repositories.

- Outcome present (`## Outcome`).
- Every repository of `## Affected repos` has at least one child (Feature or Epic) as sub-issue.
- Acceptance criteria present as a checklist a human verifies.
- No implementation details in the body.
- Every child issue that pulls in a pin (`SOURCE.txt`, a tag in a dependency) has a `Requires: <owner>/<repo>#<feature>` or `Requires: <owner>/<repo>@<milestone> released|rc` edge, in the child or in the Objective's `## Requires` (a code dependency stays a native `blocked-by` link). A pin without an edge is a gap.
- No milestone on the Objective.
- A map (`## Destination`, `map.md` `## Hand-off`): decision PBIs are no Features. A map with open decisions is not ready to be planned: the gap is `not cleared`.

## Epic

- Outcome: what is true when the Epic is done.
- Scope and out of scope.
- Features as sub-issues.
- A map (`## Destination`, `map.md` `## Hand-off`): decision PBIs are no Features. A map with open decisions is not ready to be planned: the gap is `not cleared`.

## Feature

- Goal.
- Acceptance criteria, testable.
- PBIs as sub-issues with blocked-by links.
- Milestone: the release it is planned for, or none.

## PBI

A PBI labeled `flow:research` or `flow:review` is checked against `## Research and review` instead of this list.

- No milestone (set at merge); a PBI without a parent issue may have a planned one, only when the owner named it.
- Testable acceptance criteria.
- `## Current behavior` and `## Desired behavior`, stated as behavior (not as steps).
- Files and symbols named, never line numbers (the body must stay valid while the code moves).
- Where the tests go: a `Tests:` line naming the public interface and the behavior its unit tests cover, then each integration test with what only it can show, or `no integration test` (`slicing.md`, "Test seams"). An older line `Tests: <seam>` meets the point.
- `## Out of scope`.
- Size S or M (size L: split, see `refine.md`).
- A `## Risk` section with `Level: low|medium|high.` and a reason (`risk.md`); without it the item is not ready, and `refine --check` reports it as a question.
- A `Tier: <tier> — <reason>` line (`refine` adds a missing one).
- A `Touches: <path>, <dir>/, …` line (`plan-schema.md`), shared registration files included. A missing line is a gap: `refine` proposes it from the code (the files of the change and how the last comparable change was made), asks the owner nothing; `refine --check` reports it.
- A `Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>` line when the PBI adds code (`slicing.md`, "Design": size M or L, or size S that adds a file or a type; documents or configuration only need none). `refine` proposes a missing line from the code, asks no question for it and shows it in the ready summary. Missing at size M or L it is a gap; at size S, or when the item has a valid ready mark, it is a hint and the item stays ready.

## Bug

All PBI points (no milestone included), plus repro steps or a failing test to write first.

## Research and review

A PBI labeled `flow:research` or `flow:review` asks for a report and changes no file (`prepare-issue`). No `Touches:`, `Design:`, `Tests:`, `Size`, `Tier:` or `## Risk` is asked for, and `refine` adds none.

- No milestone (as `## PBI`).
- The subject: research `## Question`; review `## Application` with `Repository:` and `Commit:`, and `## How it is started`.
- The scope, what is looked at and what is not: `## Scope`; research also `## What is known` and `## Sources`; review also `## Checklists`.
- The report: research `## Form of the answer`; review `## Severity scale` and `## Report`.
- A line `Cost limit: <amount> USD`, the amount above 0.

## Milestone

`refine M<nnn>`: read the open PBIs and Bugs of the milestone (`github-milestone` `Get-Milestones.ps1 -Mode issues`). Per item without a `Tier:` line add `Tier: <tier> — <reason>` (tier table of `plan-schema.md`; without a clear match the size fallback: S fast, M standard, L strong), then report `#<nr> Tier: <tier> — <reason>` for each changed item and `unchanged` for the rest. A missing `Design:` line is added and reported the same way (`refine.md`), but not to an item with a valid ready mark.

## Ready mark

A PBI or Bug that passes its list, has no open decision and was accepted by the owner gets the mark (#1370): the label `ready` and one marker comment.

- Marker comment: `<!-- ready: sha256=<hash> -->`, then one line (date, "accepted by the owner"). `<hash>` is the SHA-256 of the issue body as it stands after the refinement, so it covers `## Risk` and the merge marker: any edit, also of the accepted risk, voids the mark.
- `node <skill-dir>/scripts/ready-mark.mts hash|set|verify <nr>` (the hash is never computed by the model). `set` adds the label, removes `needs-refinement` and `needs-decision`, and writes the comment, or edits the one it finds; an unchanged issue is left as it is (one comment, not two). `verify` is a gate (`pass`, or `fail` with the `reason`): the label is present and the hash of the current body equals the marker of an author with write access (permission `write` or `admin`; one that cannot be read does not count).
- Who may set it: `refine`, only after the owner's answer (`## Ready summary`), or the owner by hand. A label without a matching marker counts as not ready.
- A check that fails (`refine`) removes `ready`, deletes nothing else and reports the gaps. `refine --check` is read-only: it reports `ready: true|false`.
- Not marked: Objectives, Epics, Features. Reader: the loop of `deliver`, which starts only an issue with a valid mark.

## Ready summary

`ready` is set by the owner's answer, never by `refine` alone: the answer is the acceptance of scope, decisions and risks ([ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)).

- Scope: `refine` of a Feature, an Epic or a milestone checks every open leaf (PBI, Bug) as before, then shows **one summary**; `refine <nr>` of a single PBI or Bug shows the same summary for that one leaf.
- Per leaf that passes: id, title, and `Level:` with the cause sentence of its `## Risk`; also the `Design:` line when this refinement added it.
- Leaves that fail are listed below with their gaps and get no `ready`.
- One question: **all**, **these** (a list of ids) or **none**. `ready-mark.mts set <nr>` runs for the chosen leaves only; none sets nothing. Run it after the last body edit, since any edit voids the mark.
- No answer, no mark: the non-interactive mode (a workflow subagent) returns the summary as one `questions[]` entry (options `all`, `these`, `none`; recommended `none`; `blocks` the leaf ids) and writes no label and no marker.
