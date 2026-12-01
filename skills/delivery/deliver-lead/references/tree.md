# Tree flow

A Feature, an Epic or a milestone (its Features): one lead for all open PBIs and Bugs of the tree, one leaf at a time. `scripts/step.mts tree` asks the gate `next-issue`, drives the leaf flow of that leaf itself and returns its actions; the lead keeps no list of leaves. The verbs are the contract of [host-verbs.md](../../deliver/references/host-verbs.md).

## Actions

Execute an action of a leaf as [leaf.md](leaf.md) says (starting a worker, waiting, a blocked worker, review notes) and pass its outcome back to `step.mts tree`.

| `do`            | Execute, as in the leaf flow                                            |
| :-------------- | :---------------------------------------------------------------------- |
| `start-worker`  | start the implementer or reviewer of the leaf in flight                 |
| `wait-any`      | wait for its worker, or `timeout` seconds without `handles` (see `why`) |
| `read-result`   | read the report, or answer a blocked worker                             |
| `answer-worker` | send the text to its worker                                             |
| `ask-owner`     | ask the owner                                                           |
| `end`           | nothing: the run is over; report `report`                               |

## Leaves

- The `end` of a leaf is not returned: a merged leaf goes under `delivered` (with `pr` and the `reason` of its leaf flow, which names what was not removed or closed), one without a merge under `waiting` with that `reason`. Then `next-issue` is asked again. A leaf that is not delivered is not started again in this run.
- A start the host refused starts no further leaf, as the next start would be refused as well: the run ends with the reason of that leaf, which is under `waiting`. A new run, or `--resume`, starts it again.
- Leaves run one at a time: `deliver.parallel` above 1 counts as 1.
- A leaf in `agent:handover` or of another repository is held.

## Merged and still open

The leaf flow closes the issue its own merge delivered where nothing else does (`## Closing the issue` of the leaf flow). A merged leaf that is still open is never started; with nothing else to do the script waits for the close, 30 minutes when the repository closes it (closing automation, the default branch, or workflows it cannot read), else 2 minutes, then ends with it under `waiting`: a person closes it.

## Closing a Feature

At the end the script closes each Feature of the tree (the one led, those of an Epic, those above the leaves this run started; never an Epic) once all its sub-issues are closed and nothing else will: the rule of `## Closing the issue` of the leaf flow (a base that is not the default branch and has no closing automation; unreadable workflows close nothing). A held or open sub-issue keeps it open. A failed close is only named in the report; a closed Feature is left as it is. A milestone run does not look for a Feature none of whose leaves it started.

## Resume

A new lead passes `--resume` on its first call with the run id of the lead before. The script resumes the leaf in flight (`## Resume` of the leaf flow), unless it was closed without a merge, and reads the other open leaves from the tracker again. Never pass a handle of the lead before.

## End

`report` holds `ref`, `outcome` (`done`: no leaf is open; else `held`), `reason`, `delivered`, `waiting` (each held leaf with its reason), `features` (each with `closed` and its `reason`: report whether it is closed; one left open is a person's or the automation's to close) and, for a milestone whose tree is done, `release`: the word of the gate `release-gate`, run once per run, its `reason`, the `retro` comment or the `retroCommand` still to run (named, not run). A person decides what follows; never work around a gate.
