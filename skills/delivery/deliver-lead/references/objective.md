# Objective flow

An `[Objective]`: one lead for the ready PBIs and Bugs of all its repositories, several leaves in flight at once (see Leaves). `scripts/step.mts objective <owner>/<repo>#<nr>` reads the plan of the Objective again on every call, drives the leaf flow of each leaf itself, in the repository of that leaf, and returns its actions; the lead keeps no list of leaves. The verbs are the contract of [host-verbs.md](../../deliver/references/host-verbs.md).

## Actions

Execute an action of a leaf as [leaf.md](leaf.md) says (starting a worker, waiting, review notes, `close`) and pass its outcome back to `step.mts objective`.

| `do`           | Execute, as in the leaf flow                                                                                                               |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `start-worker` | start the implementer or reviewer of the leaf in flight, the triage worker of a case, or a loop member, in the repository its `repo` names |
| `wait-any`     | wait for the worker, or `timeout` seconds without `handles` (see `why`)                                                                    |
| `end`          | nothing: the run is over; report `report`                                                                                                  |

Every `start-worker` names `repo` (`<owner>/<repo>`): the adapter makes the worker's worktree in that repository, as host-verbs.md says. An adapter that cannot refuses the start; the run then ends with that reason.

## Leaves

- Gaps of the plan (an open Feature without an open PBI or Bug) end the run before any start: the `report` names them under `gaps`.
- The next leaf is the first one the plan calls ready: repositories in the start order of the plan, then by number. A leaf labelled `agent:handover`, or merged while its issue is still open, is held. The leaves of a deferred Feature are no work.
- A new leaf starts while fewer than `deliver.parallel` leaves of its repository (default 1) and fewer than `deliver.maxSessions` leaves of the run (default 3) are in flight; both come from the config of this checkout and are counted from the events on every call. A value that is no whole number from 1 is a usage error before any start. At a limit the step returns one `wait-any` with the handles of all leaves in flight and the shortest timeout; pass the outcome of the first worker with its `handle`. A leaf that ends frees its place in the same call. One leaf merges at a time per repository (the others wait); leaves of two repositories may merge at once.
- Two leaves with the same number in two repositories are two leaves, each with its own workers and its own result.
- The `end` of a leaf is not returned: it goes into the report, then the plan is read again. A leaf that is not delivered is not started again in this run.
- A start the host refused starts no further leaf, in any repository: the run ends with the reason of that leaf.
- A plan that cannot be read ends the call with `fail`; no leaf is taken. Report it and stop.

## Loop members

A repository chooses who delivers it: `deliver.objectiveMember` of its own `.agents/config.json`, read through its tracker at the base branch (`deliver.base` of this checkout), once per run and repository. The step records it in the events (step `member-kind` of the task `objective`) before anything of the repository starts; a later call takes the recorded kind.

- `lead` (the default, also without the key or the file): the leaf flow above.
- `loop`: the lead takes no leaf of the repository. Per open, not deferred Feature with at least one ready leaf the step writes the step `member` (`deliver.repo`, `deliver.feature`, `deliver.leaves`) and returns one `start-worker` with `role` `loop-member`, the `repo`, the name `#<feature> loop` and a brief: run `node <deliver-skill-dir>/scripts/deliver-loop.mts --feature <nr>` in the worktree, wait for it to end, report `exit code: <n>` and its last summary lines, change nothing itself. The path comes from the `deliver` skill next to the lead; without one the call ends with `fail` before the start. A Feature is given to a member once per run.
- A member counts as one leaf in flight of its repository (`deliver.parallel`, `deliver.maxSessions`). Its wait uses `MEMBER_BUDGET_S` (6 hours), not the session budget of a leaf worker.
- When the member is `done` the step closes it and reads the tracker, never a file of the loop: the closed leaves of its Feature are `delivered`, the open ones `waiting` with their hold labels (`agent:handover`, `needs-decision`, …) and the exit code the member reported. A member that is `blocked`, `error`, `gone`, refused or past its budget holds its Feature with that reason and gets no second start, because its loop may still run; it stays in `open`.
- Another value ends the step with a usage error that names the repository, before anything is written. A config that cannot be read (a failed read, no JSON, no object) holds that repository with the reason and starts nothing in it; the other repositories go on.
- Waiting for releases, the release gate and the triage stay with the lead.

## Waiting for an upstream release

A leaf whose `Requires:` line or blocker of another repository is not released is not ready (its reason reads `upstream <release> not released`) and is never started, also not after a wait. An invalid `Requires:` line is dropped, as in the plan, and holds nothing.

- While a leaf is in flight nothing changes: the next call reads the plan again, so a release tagged meanwhile makes its leaves ready.
- Nothing is in flight and the only leaves left that could start are held by upstream reasons alone: the step returns `wait-any` without `handles`, with a `timeout` (30 to 300 seconds, half the time waited so far) and a `why` that names the open releases. Wait `timeout` seconds and call the step again; it does not end the run as done. A leaf held by another reason as well (a hold label, an open blocker) makes no wait.
- Each repository with such leaves has one attention `waiting-<owner>/<repo>` (`deliver.waiting-upstream`, `needsYou` true when nothing runs). It is written when its text or `needsYou` changes, never on a repeated call, and resolved (`attention.resolved`) when the release exists.
- The wait is limited by `deliver.handoverMinutes` of this checkout (default 120, a whole number from 0): that long after the last leaf ended (or the run started) without a leaf in flight, the run ends `held` with the reason `waiting for <release>: yours to release`; with `0` it ends at once. The attention stays open for the owner. The next start goes on from the tracker.

## Triage of a held leaf

A leaf the owner would have to look at is judged first by one `deliver-triage` worker, as in the loop's Objective run. A case is a leaf whose leaf flow ended in this run with the class `owner-decides` or `failed` (kind `handover`), or an open leaf the plan holds for the label `needs-decision` that this run did not take (kind `needs-decision`). The classes `owner-merges` and `refused` are the owner's and get no worker.

- Per case, once per run: the step writes `<run folder>/<owner>/<repo>/triage-<kind>-<nr>.case.json`, the event `deliver.triage.started`, then returns a `start-worker` with `role` `triage`, the `repo` of the case and the model of the role `triage`; the brief names the `SKILL.md` of `deliver-triage` next to the lead with `--case <file> --result <file>`. The worker is named `#<n> triage` and its `env` names the result file (`DELIVER_TRIAGE_FILE`). It never merges and writes no `agent:*` label. Execute it as any worker and pass its outcome back; the lead keeps working the other leaves meanwhile.
- When the worker is `done` the step reads its result file and applies it as the loop does (`parseTriage`). `answer` on a `needs-decision` case: one answer comment (by its marker) and the label removed; the plan is read again, so the leaf is ready and starts in this run when it was not taken before. `drop`: the leaf leaves the `waiting` list of the report and the `triaged` list says so. `rerun-ci`: the job is re-run once per run and job.
- `draft-issue`, `needs-owner`, an invalid or missing result (its reason never quotes the file), a worker that ended without a result (`blocked`, `error`, `gone`, a session timeout) and every action the lead may not apply (an `answer` to a hand-over, a second `rerun-ci` of a job, any action but `draft-issue` on a protected-path or merge-risk hand-over, an error while applying) write the prepared text (with the triage's proposal) to `<case>.md` in the run folder and appear in `report.needsYou` with its path. A triage worker gets no second try.
- Events: `deliver.triage.started` before the action is returned, `deliver.worker` (role `triage`), `deliver.triage.done` with the `action` and the lines `triaged` / `needsYou` the report lists. The step closes a `done` worker (`close`); one that ended without a result stays in `open`.

## Closing a Feature

At the end the script closes each Feature of the plan that is not deferred and whose sub-issues are all closed, in its repository, as the tree flow does. A run that ends on gaps closes none. A deferred Feature is never closed here.

## Release of a delivered unit

A unit is the milestone of a repository's Features, or a Feature without a milestone. A unit with a milestone is delivered when every non-deferred Feature of it is closed or has only closed sub-issues, and its milestone is not released. The step then runs `release-gate` for that repository and milestone (the tracker of the repository with the milestone as selection) as soon as that holds, also while leaves of other repositories are in flight, and not only at the end.

- Once per unit and run: the result is the step `release-gate` of the task `objective` (`deliver.repo`, `deliver.unit`, `deliver.release`: word, reason, the retro comment or the `retroCommand`), written before the attention; a later call or lead takes the recorded result. The gate only reads. A failed read is the word `fail` with its reason in the report of that unit; it ends nothing and blocks no other repository.
- Then one attention `release-<owner>/<repo>@<milestone>` (`deliver.release`, `needsYou` true) says the release of that repository and milestone is the owner's. It is written once and never resolved here; the lead goes on with the other repositories.
- The lead opens and merges no pull request into a default branch, and runs no retro. Name `retroCommand` (`/retro --milestone <M> --post`, for a checkout of that repository) to the owner; the retro of the Objective is `retro --objective`, run by the owner at its close.
- A Feature without a milestone is a unit of its own: listed as delivered, with no gate and no attention.

## Resume

There is none: a new lead starts a new run, which reads the plan from the tracker, and each leaf it takes starts as `## Resume` of the leaf flow says. Never pass a handle of the lead before.

## End

`report` holds `ref`, `outcome` (`done`: no leaf is open; else `held`), `reason`, `partlyReleased` (the only open Features are deferred), `gaps` when the plan has some, `repositories` in start order, each with `delivered` (with `pr` and the `reason` of its leaf flow), `waiting` (each held leaf with the reasons of the plan, or the `class` and `reason` of its leaf flow) and `features` (each with `closed` and its `reason`; a deferred one is marked `deferred`), and `units` (each delivered unit: `unit`, the milestone or `#<feature>`, and for a milestone `gate` with `result`, `reason`, and the `retro` comment or the `retroCommand` still to run), and `open`, the workers left open with their `repo`, `triaged` (what the triage applied) and `needsYou` (the cases for the owner, each with the path of its prepared text) when there are some. `runReport` is the path of `report.md` of the run, a flow per leaf named `<owner>/<repo>#<nr>`; name it. The config of this checkout (`deliver.base`, `deliver.tracker`, `deliver.harness`, `deliver.review`, `deliver.handoverMinutes`, `models`) holds for every repository; only `deliver.objectiveMember` is read per repository. There is no retro in this flow and no release pull request; the release gate runs per delivered unit (see above); `--retro` is refused.
