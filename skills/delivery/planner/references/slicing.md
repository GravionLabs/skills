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

## Architecture

The plan of a Feature decides the architecture before it cuts the items. Testability is one of the criteria: unit tests cover most behavior, and few integration tests show that the parts work together (`implementation` `references/test-quality.md` `## Unit and integration tests`).

The plan field `architecture` is the text of the section `## Architecture` of the Feature. It is short and says:

- where the rules live;
- which boundaries they have to the database, the network, the clock and the UI;
- which dependencies are allowed, for example which part may import which;
- which few flows get an integration test.

No new code, or no choice to make: one sentence. A section the Feature already has is the start: keep what still holds.

A choice that lasts goes to the owner in `questions[]`: a new boundary, a pattern such as repositories, a new dependency or framework, also one for tests. It has options and a recommendation, and its `why` names testability. With `governance` it is a decision PBI (`governance.md`, `github-issue` `references/decisions.md`). What an ADR or `AGENTS.md` has decided is not asked again.

## Test seams

Adapted from `tdd` and `to-spec` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT License, Matt Pocock). Reworded for this hub.

Per item the plan names the public interface its unit tests go through (`items[].seam`), the behavior they cover, and then each integration test with what only it can show:

- `Tests: <seam>: <behavior its unit tests cover>; integration: <flow>, <what only it can show>`
- `Tests: <seam>: <behavior its unit tests cover>; no integration test`

Which seam:

- The cheapest public interface that owns the behavior, as `implementation` `references/test-quality.md` `## Which test for what` says: for a rule the function or type that decides, for a flow its handler with the boundaries replaced.
- An existing seam (find it in the exploration) is recommended only when it needs no database, server or browser for a plain rule. Else name the seam the new code gets, also when every test of the repository uses a database.
- Few seams: ideally one per item; every extra seam is a reason to look again.
- A new seam is a question in `questions[]` (`questions.md`) only when such an existing seam could show the behavior too: the options are both, the existing one is `recommended`, `blocks` lists the item.
- An item that is only a query, a lock, a transaction or a migration has no unit test to name: `Tests: integration: <flow>, <what only it can show>`.

A plan sets no quota or percentage of unit tests. An older issue with only `Tests: <seam>` stays valid.

## Design

A `pbi` or `bug` body that adds code has one line in its Technical notes, one or two sentences:

`Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>`

The middle part names what decides with values in and values out, and the interface or caller between it and the database, network, clock or UI; code without I/O says `no I/O`. The boundary is what must stay true, for example which module does not import which, or which interface stays the only entry. An older line without the middle part stays valid. The line is needed for size M or L, and for size S that adds a file or a type. Documents or configuration only: no line.

Before you write it, look at the size and the responsibilities of the existing files in `Touches:`. The limit of a repository is one it states (`AGENTS.md` or a file it refers to, an ADR, the config of a check such as a line limit), never a number of your own. When a file is the wrong place for the new code, or is above that limit:

- name a new file in `Design:` and in `Touches:`, or
- when the new code only fits after existing code is moved, plan a small `refactor:` item first, which `blocked_by` puts before this one.

When the rule that the item changes sits in I/O code today (a handler, a query, a component), plan a small `refactor:` item before it that takes the rule out, only for the code the item touches.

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
