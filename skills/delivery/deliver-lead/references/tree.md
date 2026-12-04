# Tree flow

A Feature, an Epic or a milestone (its Features): one lead for all open PBIs and Bugs of the tree, `deliver.parallel` leaves at once (default 1). `scripts/step.mts tree` asks the gate `next-issue`, drives the leaf flow of each leaf itself and returns its actions; the lead keeps no list of leaves. The verbs are the contract of [host-verbs.md](../../deliver/references/host-verbs.md).

## Actions

Execute an action of a leaf as [leaf.md](leaf.md) says (starting a worker, waiting, review notes, `close`) and pass its outcome back to `step.mts tree`. The final `report` lists the workers left open under `open`.

| `do`           | Execute, as in the leaf flow                                             |
| :------------- | :----------------------------------------------------------------------- |
| `start-worker` | start the implementer or reviewer of a leaf in flight                    |
| `wait-any`     | wait for the workers, or `timeout` seconds without `handles` (see `why`) |
| `end`          | nothing: the run is over; report `report`                                |

## Leaves

- The `end` of a leaf is not returned: a merged leaf goes under `delivered` (with `pr` and the `reason` of its leaf flow, which names what was not closed), one without a merge under `waiting` with its `class` ([leaf.md](leaf.md), End) and that `reason`. Then `next-issue` is asked again. A leaf that is not delivered is not started again in this run.
- A start the host refused starts no further leaf, as the next start would be refused as well: the run ends with the reason of that leaf, which is under `waiting`. A new run starts it again.
- A leaf in `agent:handover` or of another repository is held. With `deliver.requireReady` a leaf without a valid ready mark is held too, under `waiting` with the reason `not ready` or `not ready: changed since its acceptance`.

## Parallel leaves

With `deliver.parallel` above 1 a new leaf starts while a slot is free and a leaf is ready, and `wait-any` names the handles of all leaves in flight with the shortest of their timeouts: pass the outcome of the first worker with its `handle`, or `{ "state": "timeout" }` without one, which ends only a leaf whose own time is over; pass `name` with the outcome of `start-worker`, a refusal too. A handle no leaf of the run knows is an error of the script (`fail`), never a timeout. One leaf merges at a time: another waits (`why`) until that merge step has ended. A leaf that ends frees its slot while the others go on.

## Merged and still open

The leaf flow closes the issue its own merge delivered before the next leaf is chosen (`## Closing the issue` of the leaf flow); a merged leaf that is still open (merged by someone else, or a failed close) is never started and ends under `waiting`: a person closes it.

## Closing a Feature

At the end the script closes each Feature of the tree (the one led, those of an Epic, those above the leaves this run started; never an Epic) whose sub-issues are all closed; the milestone of what it closed needs the repository's close-merged-issues in the version with GravionLabs/ci#300. A held or open sub-issue keeps it open. A failed close is only named in the report; a closed Feature is left as it is. A milestone run does not look for a Feature none of whose leaves it started.

## Progress

The script writes the core event `progress` (`done`, `total`, `label` `PBIs`) at the start of the run and whenever a count changes, so a display shows "x of y issues": `done` counts the leaves this run took whose leaf flow ended, `total` the leaves of the tree, read again on every call (a tree that grows carries the new value). A leaf run (`step.mts leaf`) writes `progress` 0/1 at its start and 1/1 at its end.

## Resume

There is none: a new lead starts a new run, which reads the open leaves from the tracker, and each leaf it takes starts as `## Resume` of the leaf flow says. A leaf in `agent:handover` is held and listed under `waiting`. Never pass a handle of the lead before.

## End

`report` holds `ref`, `outcome` (`done`: no leaf is open; else `held`), `reason`, `delivered`, `waiting` (each held leaf with its reason, and its `class` when its leaf flow ended in this run), `features` (each with `closed` and its `reason`: report whether it is closed; one left open is a person's to close) and, for a milestone whose tree is done, `release`: the word of the gate `release-gate`, run once per run, its `reason`, the `retro` comment or the `retroCommand` still to run (named, not run: only when the retro is off). `runReport` is the path of `report.md` of the run, a flow per leaf and the cost totals (`leaf.md`); name it. A person decides what follows; never work around a gate.

## Retro

`deliver.retro` is `off` (default, #1456), `milestone` or `always`; `--retro` (a `step.mts tree` flag) means `always` and wins. A tree run ends with the retro when it is on: a milestone from `milestone` on, a Feature or Epic only with `always`. Then `report.retro.command` is `/retro --run <run folder> --milestone <M> --post` or `/retro --run <run folder> --issue <nr> --post`; the lead runs it as the skill `retro` after the release gate (the run folder holds the worker data and `report.md`) and names the comment it posts: on the Feature of the milestone (`<!-- retro: <M> -->`) or on the Feature or Epic led (`<!-- retro: #<nr> -->`, edited on a rerun). With the retro off a Feature or Epic run ends without a retro or release line, and a milestone run keeps `release.retroCommand` (named, not run). A retro that fails never changes the outcome of the run.
