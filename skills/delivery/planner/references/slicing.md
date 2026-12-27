# Slicing rules

Adapted from `to-tickets` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT License, Matt Pocock). Reworded for this hub.

## Vertical slices

- Each item delivers one thin end-to-end behavior and is verifiable alone: a test, command or visible result proves it without the other items.
- Each item fits one fresh session: a reader can finish it from its body without re-exploring. Too big for that → split; too small to verify alone → merge.
- Slice by behavior, not by layer. "Add column", "add endpoint", "add UI" as three items is a horizontal split; one item per user-visible behavior is the target.
- Order by risk and dependency: unknowns and shared foundations first, each `blocked_by` only what it truly needs, so independent items can run in parallel.
- Two items that change the same files in a way that conflicts (both rewrite the same function or section, one moves or deletes what the other edits) get a `blocked_by` link between them: the loop starts every item without an open blocker at the same time, except that it runs two items with overlapping `Touches:` one after the other (shared docs files do not count). A shared file alone is no conflict: two PBIs that each add one line to a command list stay independent, two PBIs that both restructure that list do not.

## Cross-repository prerequisites

A native `blocked-by` is enough when another repository's issue only has to be done: it holds once the blocker is closed as completed. Write a `Requires: <owner>/<repo>@M<n> released|rc` or `Requires: <owner>/<repo>#<feature>` line only when the work consumes a published release of another repository (a crate, a package, a pinned binary).

## Test seams

Adapted from `tdd` and `to-spec` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT License, Matt Pocock). Reworded for this hub.

Per item the plan names the public interface its tests go through (`items[].seam`, body line `Tests: <seam>`).

- Existing seam first: reuse an interface that already has tests (find them in the exploration).
- Highest seam possible: the command, endpoint or public function a caller uses, not a helper below it.
- Few seams: ideally one per item; every extra seam is a reason to look again.
- A new seam is one with no existing test at that interface and not obvious from the code. It becomes a question in `questions[]` (`questions.md`): the options are the new seam and the existing one, the existing one is `recommended`, `blocks` lists the item.

## Design

A `pbi` or `bug` body that adds code has one line in its Technical notes, one or two sentences:

`Design: <where the new code lives and why>; <boundary that holds>`

The boundary is what must stay true, for example which module does not import which, or which interface stays the only entry. It is needed for size M or L, and for size S that adds a file or a type. Documents or configuration only: no line.

Before you write it, look at the size and the responsibilities of the existing files in `Touches:`. The limit of a repository is one it states (`AGENTS.md` or a file it refers to, an ADR, the config of a check such as a line limit), never a number of your own. When a file is the wrong place for the new code, or is above that limit:

- name a new file in `Design:` and in `Touches:`, or
- when the new code only fits after existing code is moved, plan a small `refactor:` item first, which `blocked_by` puts before this one.

## Wide refactors

A change touching many call sites is never one item. Plan it as:

1. **Expand**: add the new API or shape next to the old one; everything still passes.
2. **Migrate**: batches of call sites, each batch one item (`blocked_by` the expand item), each green on its own.
3. **Contract**: remove the old API once the last batch landed (`blocked_by` every migrate batch).

## ADR first

A PBI that needs an ADR before its implementation is split into two PBIs, never one issue with two pull requests:

1. an ADR PBI (`docs: ADR <topic>`), whose pull request writes the ADR and closes it (`Closes #<n>`);
2. an implementation PBI, `blocked_by` the ADR PBI, which holds the rest of the work.

The ADR pull request of a PBI never refers to it without closing it: a reference that does not close is read as delivered.

## Sizing

| Size | Meaning                                                        |
| :--- | :------------------------------------------------------------- |
| S    | a few files, one concern, minutes of work                      |
| M    | one module or component with its tests, one session            |
| L    | at the edge of one session; split it unless it cannot be split |

## Skill installer files

A PBI that installs, updates or syncs skills (`skills-manage`, `npx skills add` or `update`) also changes what the installer writes. List these in its `files`, or they stay stale:

- `skills-lock.json`
- `.claude/skills/<name>` (the link, a copy on Windows) and `.agents/skills/<name>/` per installed or removed skill; `.claude/skills/*` when the names are not known yet

Leave out a path the repository ignores (`git check-ignore <path>`): it is local install state and in no pull request.

## The label `interactive`

The label `interactive` marks work that needs a person while it is done: a portal or store, secrets, a device test. The loop skips it; deliver it in a session: `/deliver <nr>`. The plan names these PBIs (ids and titles) in the summary and the reply.
