# Leaf flow

One PBI or Bug: implemented, reviewed, guarded and merged. `scripts/step.mts` runs the flow and its gates; the lead executes what it returns. The verbs, their results and failure cases are the contract of [host-verbs.md](../../deliver/references/host-verbs.md); the adapter loaded in step 2 maps them to the host.

## Actions

`do` is a verb of the contract, or `end`. Execute exactly the one action of the line, with its fields, then pass its outcome back.

| `do`            | Execute                                                                                                                | Outcome (`--result` file)                                                                                                                                   |
| :-------------- | :--------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start-worker`  | start one worker with `name`, `brief`, `model`, `effort` and a worktree of its own (below)                             | `{ "handle": "…", "name": "<its name>" }`; refused or failed: `{ "error": "<reason>" }`                                                                     |
| `wait-any`      | wait for the first of `handles`, at most `timeout` seconds; no `handles`: wait `timeout` seconds (`why` says for what) | `{ "handle": "…", "state": "done" }`; `state` also `blocked` (add `question`), `error`, `gone` or `timeout`; no `handles`: `{ "state": "timeout" }`         |
| `read-result`   | read the final report of `handle`; with `question` the worker is blocked (below)                                       | `{ "handle": "…", "report": "<text or path>" }`; none: `"report": ""`; with `question`: `{ "handle": "…", "answer": "sent" }`, `refused` or `owner` (below) |
| `answer-worker` | send the action's text to its worker                                                                                   | `{ "handle": "…" }`; refused: add `error`                                                                                                                   |
| `ask-owner`     | ask the owner the action's question with its options                                                                   | the answer in `report`; no answer: `error` `deferred`                                                                                                       |
| `end`           | nothing: the run is over                                                                                               | none; report `report`                                                                                                                                       |

Every outcome of a verb that concerns a worker names its `handle`: an outcome without it is not read.

## Starting a worker

- A start the host refused or that failed (`error`, no handle) ends the run with `the <role> did not start: <error>`. Nothing happens to the issue: no `agent:handover`, comment or attention, the `agent:*` label stays. A new run, or `--resume` with the same run id, goes on with that start.
- `brief` goes to the worker unchanged. `model` is already resolved: pass it as it is.
- `effort` (absent when none): already resolved, the implementer's from its tier (`models.effort`), the reviewer's from `deliver.review.effort`: pass it as it is. A host that cannot set it ignores it.
- Implementer: the worktree starts from `base`; the worker works on `branch`. A fix round or the repair of a conflict at the merge (one per issue and run) pushes to the open pull request of `branch`. An open pull request that changes a protected path gets no worker, not even a conflict repair: it is handed over (under the loop, its repair of handed-over pull requests takes the conflict at the end of the run).
- A fix round or a repair starts although an earlier worktree still holds `branch`: its brief says to work detached and push with `git push origin HEAD:<branch>`.
- Reviewer: the worktree is detached at `head`, a fresh one, never the implementer's.
- An issue with a parent Feature gets it as context of its review. The brief passes `--feature-file <run folder>/<nr>.feature.md`, the text and the author rule of the loop ([loop.md](../../deliver/references/loop.md), Review), written anew for each review attempt. A failed read of the Feature is a failed review attempt: it is read once more within the review retry of the round, then the issue is handed over (`review failed: …`).
- A host that cannot start a worktree from a branch or commit: append to the brief the commands that fetch and check out what the line above names.
- `env` names the files the worker writes. Create their folders if missing; set the variables if the host can, else the brief already names the paths.

## Waiting

`timeout` covers the whole wait. When the host's wait returns earlier without a state, wait again; send `timeout` only once that time has passed. Pass `blocked` back with the question: never answer a worker unless an action says so.

An `error` is a worker that ended without a result: the step starts once more within the timeout limit (one per issue and run). A host that knows the harness itself failed (an expired login, a rate limit) and has already waited for it adds `"failure": "harness"`: the step then starts again within the limit `harness` (three per issue and run), and the timeout limit stays unused.

A `read-result` with `question` says so. A question about the flow of the work (which option of the issue, where a file goes): send the answer with `answer-worker`, then pass `"answer": "sent"`, or `"refused"` when the host refused it. A permission, secret or credential question, or one only the owner can decide: never answer it, pass `"answer": "owner"` with the `question`; the script hands the issue over. Each question waits within the worker's session budget; past it the script hands over.

## Review notes

A reviewer posts no comment (`--no-comment` in its brief; permission mode auto can deny a worker's `gh pr comment`): it puts its review text into the `comment` of the verdict file. The script posts it on the pull request as data (a code block, at most 20 000 characters, no HTML comment), without a `comment` the findings and unmet criteria, once per verdict file (`<!-- deliver-review-text: <round> <sha> <digest> -->`).

Each review round with a verdict comments it on the issue, once per marker, as the loop does (`<!-- deliver-review-summary: <round> <verdict> <sha> -->`). A round replayed on resume writes no second note.

## Closing the issue

After a merge the flow performed itself, the script closes the issue as completed (an already closed one is fine) only when nothing else will: the base is not the default branch and no closing automation runs for it. Closing automation is a workflow on the base, read before the merge, that uses `release-branch.yml` or its close action for merged issues (`GravionLabs/ci`) and runs on a push to the base; it closes the issue itself, sets its milestone and closes parents (a trigger the script does not understand counts as running; closing by anything else is not detected). Also only while the tracker says that pull request delivers the issue. A pull request merged by anyone else, or by an attempt the events do not record as the merge of this run, closes nothing. Unreadable workflows or a failed close are named in `reason` (`merged; issue not closed: …`); the outcome stays `merged`: report it, a person checks the issue.

## Cleaning up

After a merge the tracker confirms, the script removes what this run created for the issue:

- the worktrees of the workers its events record, found by the handle (Claude Code: `.claude/worktrees/agent-<handle>`), each only when its worker is known to have ended, it is not locked, it is not the lead's own checkout, it holds no uncommitted change (ignored files go with it) and its commit is in the merged pull request, the base or the default branch. Another host's worktrees are not found and stay;
- the local branches `worktree-agent-<handle>` of the workers known to have ended (also where the worktree stays) and the branch of the issue, when the merge contains them and no worktree holds them;
- the branch of the issue on `origin`, when it is still at the merged commit.

The branch of the issue counts as created by the run only when it existed nowhere before the first implementer of this run (`deliver.newBranch`): one of an earlier run, or of the loop, stays. Nothing is forced or unlocked, and the base and default branch are never removed. What cannot be removed is named in `reason` (`not removed: …`); the outcome stays `merged`. Report it: a person removes it. Without a merge nothing is removed.

## Resume

A new lead (new session, the workers of the lead before gone) passes `--resume` on its first call, never with `--result`; every later call is as usual. With the run id of the lead before, the script goes on from its events: a pending start is returned again (a refused one too, and that resume is not counted), a worker the lead before started is never waited for, and what that worker left counts (an open pull request goes to review, a verdict file to its verdict, else the step starts once more). With a new run id, or after a task that ended without a merge, the `agent:*` label decides: `implementing` with an open pull request goes to review, without one the implementer starts again; `review`, `approved` and `changes` take the verdict bound to the head of the pull request (the newest review round of the run, if its file is unchanged since the round, or a `changes` mark of the loop's login), else review: an `approve` mark is no verdict, and a mark only raises the risk level: without a result file only a level above `medium` counts (ADR 0013); `handover`, or a hand-over of the run, stays with the person; a merged pull request ends without a merge.

Each resume that goes on is counted for the issue and run (`deliver.counted` `resume` on its step): the fourth one hands the issue over (`resume limit`) before any worker starts or wait opens; a new run starts with fresh limits. Review rounds are numbered over the whole run, a restart too, so the retry limit of a round applies and an earlier verdict file stays.

Always start a new worker: never pass a handle of the lead before.

## End

`report` holds `issue`, `outcome` (`merged`, or `ended` without a merge), `reason` and, when known, `pr`, `gate` with its word `result`, and `backmerge`. A merge the script performed reads `merged by the step script (gate merge-approved: pass)`; `merged` alone says nothing about who merged. After `ended`, a person decides the next step; never work around the gate.
