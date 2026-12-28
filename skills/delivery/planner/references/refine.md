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
- Missing `## Risk` (PBI or Bug): the item is not ready; assess it per `references/risk.md` and put the level to the person with the gaps.
- Missing `Tier:` line (PBI or Bug, `references/ready.md`): add `Tier: <tier> — <reason>` to the body, the tier from the table of `references/plan-schema.md` (size S fast, M standard, L strong, else standard). Each change is listed in the report with its item and tier; an existing line is never changed. `refine M<nnn>` does this for every open PBI and Bug of the milestone and reports the items it changed (`references/ready.md`).
- Missing `Touches:` line (PBI, `references/ready.md`): propose `Touches: <paths>` from the code, planned new files and shared registration files included (`plan-schema.md`); facts, no question to the owner. An existing line is never changed, except for a new file of `Design:` (next point).
- Missing `Design:` line (PBI or Bug that adds code, `references/ready.md`): a gap at size M or L, else a hint. Add it from the code per `references/slicing.md` `## Design` and show it in the ready summary, which the owner accepts; no question of its own. An existing line is never changed. A new file it names that `Touches:` does not cover is appended to `Touches:`. A needed refactoring item is proposed like a split, created only after approval. List each added line in the report. `refine M<nnn>` does this too. An item with a valid ready mark stays ready: it gets no line and the missing one is no gap. Any edit voids a ready mark: a body whose mark is valid (`ready-mark.mts verify` passes) stays unchanged where nobody can answer the summary (non-interactive, `refine M<nnn>`).
- Labels: open decision left → add `needs-decision` and post the question as a comment (create a missing label with `gh label create`). A gap: `ready` removed, nothing else deleted. `ready` and a hold label never stay together.
- `ready`: only the owner's answer sets it (`references/ready.md`, `## Ready summary`). After the last body edit, show one summary of the leaves that pass (a Feature, an Epic, a milestone: every open leaf; a single PBI or Bug: that one), ask all, these or none, and run `node <skill-dir>/scripts/ready-mark.mts set <nr>` for each chosen leaf only (label `ready`, remove `needs-refinement` and `needs-decision`, one marker comment with the hash of the body, `## Ready mark`). Non-interactive: return the summary as one `questions[]` entry and set nothing.
