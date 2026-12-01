# Leaf flow

One PBI or Bug: implemented, reviewed, guarded and merged. `scripts/step.mts` runs the flow and its gates; the lead executes what it returns. The verbs, their results and failure cases are the contract of [host-verbs.md](../../deliver/references/host-verbs.md); the adapter loaded in step 2 maps them to the host.

## Actions

`do` is a verb of the contract, or `end`. Execute exactly the one action of the line, with its fields, then pass its outcome back.

| `do`           | Execute                                                                                                                | Outcome (`--result` file)                                                                                                                                                                                         |
| :------------- | :--------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start-worker` | start one worker with `name`, `brief`, `model`, `effort` and a worktree of its own (below)                             | `{ "handle": "…", "name": "<its name>" }`; refused or failed: `{ "error": "<reason>" }`                                                                                                                           |
| `wait-any`     | wait for the first of `handles`, at most `timeout` seconds; no `handles`: wait `timeout` seconds (`why` says for what) | `{ "handle": "…", "state": "done", "report": "<text or path>" }`; no report: `"report": ""`; `state` also `blocked` (add `question`, below), `error`, `gone` or `timeout`; no `handles`: `{ "state": "timeout" }` |
| `end`          | nothing: the run is over                                                                                               | none; report `report`                                                                                                                                                                                             |

Every outcome of a verb that concerns a worker names its `handle`: an outcome without it is not read.

## Starting a worker

- A start the host refused or that failed (`error`, no handle) ends the run with `the <role> did not start: <error>`. The report has class `refused`; no `agent:handover`, comment or attention. The next start goes on from the tracker.
- `brief` goes to the worker unchanged. `model` is already resolved: pass it as it is.
- `effort` (absent when none): already resolved, the implementer's from its tier (`models.effort`), the reviewer's from `deliver.review.effort`: pass it as it is. A host that cannot set it ignores it.
- Implementer: the worktree starts from `base`; the worker works on `branch`. A fix round pushes to the open pull request of `branch`; a pull request that conflicts with the base at the merge gets a fix round whose brief says to merge the base. An open pull request that changes a protected path gets no worker, not even for a conflict: it is handed over (under the loop, its repair of handed-over pull requests takes the conflict at the end of the run).
- A fix round starts although an earlier worktree still holds `branch`: its brief says to work detached and push with `git push origin HEAD:<branch>`.
- Reviewer: the worktree is detached at `head`, a fresh one, never the implementer's.
- An issue with a parent Feature gets it as context of its review. The brief passes `--feature-file <run folder>/<nr>.feature.md`, the text and the author rule of the loop ([loop.md](../../deliver/references/loop.md), Review), written anew for each review attempt. A failed read of the Feature is a failed review attempt: it is read once more as the second try of the review step, then the issue is handed over (`review failed: …`).
- A host that cannot start a worktree from a branch or commit: append to the brief the commands that fetch and check out what the line above names.
- `env` names the files the worker writes. Create their folders if missing; set the variables if the host can, else the brief already names the paths.

## Waiting

`timeout` covers the whole wait. When the host's wait returns earlier without a state, wait again; send `timeout` only once that time has passed. Pass `blocked` back with the question: never answer a worker unless an action says so.

A worker that ended without a result (`error`, `gone`, `timedOut`, a `failure: "harness"` a host names after it waited for the harness, or a reviewer without a valid verdict) gives its step one second try, whatever the cause; the next time the issue is handed over.

`done` carries the worker's report, so one call per finished worker is enough. A `done` without a report ends the issue: `the <role> left no report: the work is not done`.

A `blocked` worker (its own question, or a permission dialog of the harness) ends the leaf: the script hands the issue over with `needs-decision: the <role> asks: "<question>"`. Send the worker no text and answer nothing.

## Review notes

A reviewer posts no comment (`--no-comment` in its brief; permission mode auto can deny a worker's `gh pr comment`): it puts its review text into the `comment` of the verdict file. The script posts it on the pull request as data (a code block, at most 20 000 characters, no HTML comment), without a `comment` the findings and unmet criteria, once per verdict file (`<!-- deliver-review-text: <round> <sha> <digest> -->`).

Each review round with a verdict comments it on the issue, once per marker, as the loop does (`<!-- deliver-review-summary: <round> <verdict> <sha> -->`). A repeated call writes no second note.

## Closing the issue

After a merge the flow performed itself, the script closes the issue as completed (an already closed one is fine) only when nothing else will: the base is not the default branch and no closing automation runs for it. Closing automation is a workflow on the base, read before the merge, that uses `release-branch.yml` or its close action for merged issues (`GravionLabs/ci`) and runs on a push to the base; it closes the issue itself, sets its milestone and closes parents (a trigger the script does not understand counts as running; closing by anything else is not detected). Also only while the tracker says that pull request delivers the issue. A pull request merged by anyone else, or by an attempt the events do not record as the merge of this run, closes nothing. Unreadable workflows or a failed close are named in `reason` (`merged; issue not closed: …`); the outcome stays `merged`: report it, a person checks the issue.

## Cleaning up

After a merge the tracker confirms, the script removes what this run created for the issue:

- the worktrees of the workers its events record, found by the handle (Claude Code: `.claude/worktrees/agent-<handle>`), each only when its worker is known to have ended, it is not locked, it is not the lead's own checkout, it holds no uncommitted change (ignored files go with it) and its commit is in the merged pull request, the base or the default branch. Another host's worktrees are not found and stay;
- the local branches `worktree-agent-<handle>` of the workers known to have ended (also where the worktree stays) and the branch of the issue, when the merge contains them and no worktree holds them;
- the branch of the issue on `origin`, when it is still at the merged commit.

The branch of the issue counts as created by the run only when it existed nowhere before the first implementer of this run (`deliver.newBranch`): one of an earlier run, or of the loop, stays. Nothing is forced or unlocked, and the base and default branch are never removed. What cannot be removed is named in `reason` (`not removed: …`); the outcome stays `merged`. Report it: a person removes it. Without a merge nothing is removed.

## Resume

There is none: every `/deliver-lead <nr>` is a start with a new run id, and a start reads the tracker alone: a merged pull request of the issue ends as delivered, no open pull request starts the implementer, an open one the reviewer at its head, whatever the `agent:*` label (a start on `agent:handover` is the person's decision; the start removes every `agent:*` label). No verdict, mark or event of an earlier run decides, so an approved pull request that was not merged is reviewed once more; a mark of the loop's login only raises the risk level (ADR 0013). The limits count per run, and a worker of a lead before is never waited for: always start a new worker.

## Flow

The states of one leaf of the Feature. The flow writes one label, `agent:handover`, when it hands over; a start and a merge remove every `agent:*` label (ADR 0017). It counts two things: at most two fix rounds per run, and one second try per worker step.

```mermaid
stateDiagram-v2
  [*] --> implement: start, no open pull request
  [*] --> review: start, open pull request
  [*] --> merged: start, merged pull request
  implement --> review: pull request open
  review --> fix: changes (fix round left)
  fix --> review: pull request pushed
  review --> merge: approve, guard pass
  merge --> fix: conflict (fix round left)
  merge --> merged: merge-approved pass
  implement --> implement: no result (second try)
  fix --> fix: no result (second try)
  review --> review: no result or verdict (second try)
  implement --> ended: question, failure, refused start
  fix --> ended: question, failure, refused start
  review --> ended: third fix round, failure, guard, refused start
  merge --> ended: third fix round, failure, guard
  merged --> [*]
  ended --> [*]: class
```

## End

`report` holds `issue`, `outcome` (`merged`, or `ended` without a merge), `reason` and, when known, `pr`, `gate` with its word `result`, and `backmerge`. A merge the script performed reads `merged by the step script (gate merge-approved: pass)`; `merged` alone says nothing about who merged. After `ended`, a person decides the next step; never work around the gate.

Every `ended` report has one `class`; the hand-over comment starts with it in plain words, and `reason` stays the free sentence.

| `class`         | The comment starts with      | Ends of this class                                                                                                      |
| :-------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| `owner-merges`  | `Yours to merge.`            | `guard` or `merge-approved` says a person merges: protected paths, risk, two open pull requests                         |
| `owner-decides` | `Yours to decide.`           | a worker's question or the label `needs-decision` (an unclear issue), a third fix round (changes remain, or a conflict) |
| `failed`        | `The run failed.`            | a worker or a gate failed: a third try of a step, no report, no pull request, a wrong base, checks that do not finish   |
| `refused`       | no comment, nothing is asked | the host started no worker                                                                                              |
