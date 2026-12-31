# refine

`## …` names a section of `SKILL.md`.

`refine <nr>`: no plan, no new issues except an approved split.

- Read the issue per `## Reading an issue`.
- Check the list of its level in `references/ready.md`. Only collect gaps. With `governance` in `.agents/config.json`: also `references/governance.md` for the ADR and spec gaps.
- An Objective (`refine <owner/repo#nr>`, read with `--repo`): the `## Objective` list of `references/ready.md`, children and pins of every affected repository read-only (`## Steps` 1). Gaps (repo without child, missing `Requires:` edge, missing criteria) go to `grill-me`; results go under `## Decisions` of the Objective body.
- An Epic or Feature without children: offer the interactive plan instead of only grilling.
- A PBI of size L: propose the split into sibling PBIs (`## Output level`), created only after approval.
- Load `grill-me` with the gaps only. Update the body with the decisions (`## Decisions`) and the sharpened criteria and notes via `gh api -X PATCH repos/{owner}/{repo}/issues/<nr> -F body=@file`.
- A PBI labeled `flow:research` or `flow:review`: its list is `references/ready.md` `## Research and review`; the rules below for a missing `## Risk`, `Tier:`, `Touches:` and `Design:` do not apply, also in `refine M<nnn>`.
- Missing `## Risk` (PBI or Bug): not ready; assess it per `references/risk.md` and put the level to the person with the gaps.
- Missing `Tier:`, `Touches:` or `Design:` line: add it from the code per `references/ready.md`, without a question, and list it in the report. An existing line is never changed, except that a new file of `Design:` is appended to `Touches:`. A refactoring item it needs is proposed like a split.
- Any edit voids a ready mark: where nobody can answer the summary (non-interactive, `refine M<nnn>`), a body whose mark is valid (`ready-mark.mts verify` passes) stays unchanged.
- Labels: open decision left → add `needs-decision` and post the question as a comment (create a missing label with `gh label create`). A gap: `ready` removed, nothing else deleted. `ready` and a hold label never stay together.
- `ready`: only the owner's answer sets it (`references/ready.md`, `## Ready summary`). After the last body edit, show one summary of the leaves that pass (a Feature, an Epic, a milestone: every open leaf; a single PBI or Bug: that one), ask all, these or none, and run `node <skill-dir>/scripts/ready-mark.mts set <nr>` for each chosen leaf only (label `ready`, remove `needs-refinement` and `needs-decision`, one marker comment with the hash of the body, `## Ready mark`). Non-interactive: return the summary as one `questions[]` entry and set nothing.
