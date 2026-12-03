# Objective flow

An `[Objective]`: one lead for the ready PBIs and Bugs of all its repositories, several leaves in flight at once (see Leaves). `scripts/step.mts objective <owner>/<repo>#<nr>` reads the plan of the Objective again on every call, drives the leaf flow of each leaf itself, in the repository of that leaf, and returns its actions; the lead keeps no list of leaves. The verbs are the contract of [host-verbs.md](../../deliver/references/host-verbs.md).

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
- A new leaf starts while fewer than `deliver.parallel` leaves of its repository (default 1) and fewer than `deliver.maxSessions` leaves of the run (default 3) are in flight; both come from the config of this checkout and are counted from the events on every call. A value that is no whole number from 1 is a usage error before any start. At a limit the step returns one `wait-any` with the handles of all leaves in flight and the shortest timeout; pass the outcome of the first worker with its `handle`. A leaf that ends frees its place in the same call. One leaf merges at a time per repository (the others wait); leaves of two repositories may merge at once.
- Two leaves with the same number in two repositories are two leaves, each with its own workers and its own result.
- The `end` of a leaf is not returned: it goes into the report, then the plan is read again. A leaf that is not delivered is not started again in this run.
- A start the host refused starts no further leaf, in any repository: the run ends with the reason of that leaf.
- A plan that cannot be read ends the call with `fail`; no leaf is taken. Report it and stop.

## Waiting for an upstream release

A leaf whose `Requires:` line or blocker of another repository is not released is not ready (its reason reads `upstream <release> not released`) and is never started, also not after a wait. An invalid `Requires:` line is dropped, as in the plan, and holds nothing.

- While a leaf is in flight nothing changes: the next call reads the plan again, so a release tagged meanwhile makes its leaves ready.
- Nothing is in flight and the only leaves left that could start are held by upstream reasons alone: the step returns `wait-any` without `handles`, with a `timeout` (30 to 300 seconds, half the time waited so far) and a `why` that names the open releases. Wait `timeout` seconds and call the step again; it does not end the run as done. A leaf held by another reason as well (a hold label, an open blocker) makes no wait.
- Each repository with such leaves has one attention `waiting-<owner>/<repo>` (`deliver.waiting-upstream`, `needsYou` true when nothing runs). It is written when its text or `needsYou` changes, never on a repeated call, and resolved (`attention.resolved`) when the release exists.
- The wait is limited by `deliver.handoverMinutes` of this checkout (default 120, a whole number from 0): that long after the last leaf ended (or the run started) without a leaf in flight, the run ends `held` with the reason `waiting for <release>: yours to release`; with `0` it ends at once. The attention stays open for the owner. The next start goes on from the tracker.

## Closing a Feature

At the end the script closes each Feature of the plan that is not deferred and whose sub-issues are all closed, in its repository, as the tree flow does. A run that ends on gaps closes none. A deferred Feature is never closed here.

## Resume

There is none: a new lead starts a new run, which reads the plan from the tracker, and each leaf it takes starts as `## Resume` of the leaf flow says. Never pass a handle of the lead before.

## End

`report` holds `ref`, `outcome` (`done`: no leaf is open; else `held`), `reason`, `partlyReleased` (the only open Features are deferred), `gaps` when the plan has some, `repositories` in start order, each with `delivered` (with `pr` and the `reason` of its leaf flow), `waiting` (each held leaf with the reasons of the plan, or the `class` and `reason` of its leaf flow) and `features` (each with `closed` and its `reason`; a deferred one is marked `deferred`), and `open`, the workers left open with their `repo`. `runReport` is the path of `report.md` of the run, a flow per leaf named `<owner>/<repo>#<nr>`; name it. The config of this checkout (`deliver.base`, `deliver.tracker`, `deliver.harness`, `deliver.review`, `deliver.handoverMinutes`, `models`) holds for every repository. There is no retro and no release gate in this flow; `--retro` is refused.
