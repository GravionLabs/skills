# Objective flow

An `[Objective]`: one lead for the ready PBIs and Bugs of all its repositories, one leaf in flight at a time. `scripts/step.mts objective <owner>/<repo>#<nr>` reads the plan of the Objective again on every call, drives the leaf flow of each leaf itself, in the repository of that leaf, and returns its actions; the lead keeps no list of leaves. The verbs are the contract of [host-verbs.md](../../deliver/references/host-verbs.md).

## Actions

Execute an action of a leaf as [leaf.md](leaf.md) says (starting a worker, waiting, review notes, `close`) and pass its outcome back to `step.mts objective`.

| `do`           | Execute, as in the leaf flow                                                               |
| :------------- | :----------------------------------------------------------------------------------------- |
| `start-worker` | start the implementer or reviewer of the leaf in flight in the repository its `repo` names |
| `wait-any`     | wait for the worker, or `timeout` seconds without `handles` (see `why`)                    |
| `end`          | nothing: the run is over; report `report`                                                  |

Every `start-worker` names `repo` (`<owner>/<repo>`): the adapter makes the worker's worktree in that repository, as host-verbs.md says. An adapter that cannot refuses the start; the run then ends with that reason.

## Leaves

- Gaps of the plan (an open Feature without an open PBI or Bug) end the run before any start: the `report` names them under `gaps`.
- The next leaf is the first one the plan calls ready: repositories in the start order of the plan, then by number. A leaf labelled `agent:handover`, or merged while its issue is still open, is held. The leaves of a deferred Feature are no work.
- Two leaves with the same number in two repositories are two leaves, each with its own workers and its own result.
- The `end` of a leaf is not returned: it goes into the report, then the plan is read again. A leaf that is not delivered is not started again in this run.
- A start the host refused starts no further leaf, in any repository: the run ends with the reason of that leaf.
- A plan that cannot be read ends the call with `fail`; no leaf is taken. Report it and stop.

## Closing a Feature

At the end the script closes each Feature of the plan that is not deferred and whose sub-issues are all closed, in its repository, as the tree flow does. A run that ends on gaps closes none. A deferred Feature is never closed here.

## Resume

There is none: a new lead starts a new run, which reads the plan from the tracker, and each leaf it takes starts as `## Resume` of the leaf flow says. Never pass a handle of the lead before.

## End

`report` holds `ref`, `outcome` (`done`: no leaf is open; else `held`), `reason`, `partlyReleased` (the only open Features are deferred), `gaps` when the plan has some, `repositories` in start order, each with `delivered` (with `pr` and the `reason` of its leaf flow), `waiting` (each held leaf with the reasons of the plan, or the `class` and `reason` of its leaf flow) and `features` (each with `closed` and its `reason`; a deferred one is marked `deferred`), and `open`, the workers left open with their `repo`. `runReport` is the path of `report.md` of the run, a flow per leaf named `<owner>/<repo>#<nr>`; name it. The config of this checkout (`deliver.base`, `deliver.tracker`, `deliver.harness`, `deliver.review`, `models`) holds for every repository. There is no retro and no release gate in this flow; `--retro` is refused.
