# Loop

Start:

```powershell
node <skill-dir>/scripts/deliver-loop.mts --milestone M<nnn>
```

For one issue: `--issues <nr>`. Gates: [gates.md](gates.md). Host verbs: [host-verbs.md](../../host-poimen/references/host-verbs.md). Orchestrators: [orchestration.md](orchestration.md).

## Flags and settings

One selection, else exit 64 (not `--clean`). A flag wins over the `deliver` config key. `machineSessions`, `maxLoad`, `workerEnv` also come from the [machine config](machine-config.md) `$XDG_CONFIG_HOME/gravionlabs/deliver.json`.

| Flag                         | Key               | Default           | Meaning                             |
| :--------------------------- | :---------------- | :---------------- | :---------------------------------- |
| `--milestone <M>`            |                   |                   | PBIs, Bugs; `next`: in order        |
| `--feature <nr>`             |                   |                   | PBIs, Bugs below the Feature        |
| `--issues <nr,…>`            |                   |                   | those issues                        |
| `--objective [<o>/<r>#<nr>]` |                   |                   | Objective; bare: `objective-next`   |
| `--base`                     | `base`            | `release/next`¹   | base branch                         |
| `--tracker`                  | `tracker`         | `github`          | `scripts/tracker/<name>.mts`        |
| `--harness`                  | `harness`         | `claude`          | `claude` or `copilot`               |
| `--max`                      |                   | 0 (no cap)        | most issues of the run              |
| `--parallel`                 | `parallel`        | 2                 | sessions per repository and base    |
| `--max-sessions`             | `maxSessions`     | 3                 | cap across an Objective             |
| `--machine-sessions`         | `machineSessions` | 4                 | slots of all loops; 0: off          |
| `--max-load`                 | `maxLoad`         | 1.5               | load per core for a start; 0: off   |
| `--model`, `--review-model`  |                   |                   | refused (exit 64): set `models`     |
| `--review-harness`           | `review`          | implementer's     | `{model,harness,effort}`            |
| `--session-minutes`          |                   | 90                | session (app token: < 60)           |
| `--merge-minutes`            |                   | 30                | wait: checks, merge queue           |
| `--handover-minutes`         | `handoverMinutes` | 120               | hand-overs; 0: exit 3 at once       |
| `--wait-minutes`             | `waitMinutes`     | 120               | blockers; 0: exit 2 at once         |
| `--dry-run`                  |                   |                   | print the order only                |
| `--repair`                   |                   |                   | only the repair phase               |
| `--clean`                    |                   |                   | remove old worktrees                |
| `--ignore-blockers`          |                   |                   | ignore `blocked-by` and `Requires:` |
| `--allow-no-required-checks` | `noChecks`        |                   | base without required checks        |
| `--trust-authors`            |                   |                   | any author's issues                 |
| `--no-retro`                 | `retro`           | off               | `{ enabled, model }`                |
|                              | `requireReady`    | `false`           | only a valid ready mark starts      |
|                              | `protectedPaths`  | see below         | a hit is handed over                |
|                              | `verifierPaths`   | verifier-paths.md | a hit: `strong` review              |
|                              | `testPaths`       | test-paths.json   | test-signals.md                     |
|                              | `workerEnv`       |                   | worker env; no `DELIVER_*`          |

¹ `release/next` for `--milestone` and `--feature`, else the default branch.

- `review.issueNote` (default `false`) writes the review summary on the issue too.
- `protectedPaths` default: `.github/`, `.claude/`, the config directory, package manifests; a manifest that changes only dependencies is no hit (rules in `protected-paths.mts`). `protectedPaths` and `noChecks` are read at the merge base.
- `noChecks` (no CI): only then a pull request without a reported check merges ([gates](gates.md)).
- `localFullSuite` (default `false`, read by `/deliver`): `true` runs the full suite before the pull request.
- Unknown `deliver` keys are ignored, `DELIVER_MIN_*` is read as `DELIVER_*`, with a warning.

`machineSessions`: a lock file per slot in `$XDG_STATE_HOME/agent-events/slots`; none free: `waiting for a machine slot`. `maxLoad` is the 1-minute load; above it: `waiting for load`.

## Repair phase

A run first repairs its PRs (`<type>/<nr>-…`): red, conflicting or `agent:handover`, fresh budget each. Foreign commits, `needs-decision`: listed. `--repair`: only this.

## Flow

`leafStep` (`scripts/leaf.mts`, [leaf driver](orchestration.md#leaf-driver)) delivers each issue. Each call returns `start-worker`, `wait-any` or `end`. By hand: `step.mts leaf <nr> --run <run>`. `--report`: `report.md` (flow, cost).

```mermaid
stateDiagram-v2
  [*] --> implement: start, no open pull request
  [*] --> gate: start, open pull request
  [*] --> merged: start, merged pull request
  implement --> gate: pull request open
  fix --> gate: pull request pushed
  gate --> review: pass
  gate --> fix: red, timeout
  review --> fix: changes (fix round left)
  review --> merge: approve, guard pass
  merge --> fix: conflict, red check not red on the base, removed by the merge queue for either (round left)
  merge --> merged: merge-approved pass
  implement --> ended: question, failure, refused start
  fix --> ended: question, failure, refused start
  review --> ended: fifth fix round, failure, guard, refused start
  merge --> ended: fifth round, failure, guard
  merged --> [*]
  ended --> [*]: class
```

- Gate ([`project-gate`](gates.md)): red or `timeout`: a fix round with its output.
- Start: only the tracker decides (ADR 0016). Review: fresh worktree at the head, `--no-comment`, from round 2 `--previous` (rubric blocks only where named or changed); none if the guard hands over.
- `approve`: only the reviewed commit merges; a later push hands over. Red check: one rerun, then a fix round.
- Base with a `merge_queue` rule: the reviewed commit is queued, one pull request at a time, up to `--merge-minutes` (above the queue's 20). Removed for a failed check or conflict: an `update` round; otherwise set aside (`owner-decides`). A new run waits for the entry.
- `changes`: fix round with `--review-file`; at most 4 per issue and run (a conflict or queue removal: 3 `update` rounds; a red check alone: 2 `red`), rounds 3 and 4 a tier up, a fifth sets aside as `needs-decision`.
- No worker result: one retry; `blocked` hands over with its question. A harness failure (exit ≠ 0) waits 5, 15, 60 min; a fourth in a row ends the run (exit 5).
- A merge closes the issue. Several open PRs: hand over.
- An unpushed workflow commit (App lacks `workflows`): `workflow-push` (`owner-decides`) with branch, commit, push (#1569).

An unmerged end has a `class`, starting its hand-over comment: `owner-merges`, `owner-decides`, `failed`, `refused` (no comment).

## Risk and labels

- Level: `Level:` of `## Risk` of the pull request, at least the issue's (ADR 0020). No level hands over (ADR 0022); a merge at `high` gets a comment.
- Ready issue: merged within plan (#1427); a higher level adds `risk-raised`.
- Review tier: role `review`; `risk` uses `models.reviewByRisk`; `strong` over the floor (protected path, [verifier file](verifier-paths.md), 400 lines, 15 files, 40,000 characters, [no test or a late test change](test-signals.md)); `low` on `fast`: light; `high`: [second review](second-review.md).
- Never started: a label `needs-decision`, `needs-refinement`, `interactive`, `release-test` or `decision:<type>`; it is the reason.
- Only the loop writes `agent:handover` (ADR 0017). No mark authorizes a merge (ADR 0013).
- One comment per marker, on the first line (`<!-- deliver-handover: … -->`).

## Models

Key `models`: `tiers.<harness>.<fast|standard|strong>`, `roles.<role>`, `effort.<tier>`. Roles: orchestrator, triage, planner, implement, review, retro, release. `scripts/resolve-model.mts <role> [--tier] [--risk] [--harness] [--json]` prints it. `results.jsonl`: `model`, `tier`, `effort`, `risk`, `reviews`, `phases`.

## Objective run

`--objective <o>/<r>#<nr>`: one frontier over repositories, each in a clone. Unit: the milestone of open, not `deferred` Features; starts when its `Requires:` hold. `--dry-run`: plan. Folder `<events dir>/deliver/<run>/<owner>/<repo>/`; `partly released` (exit 0): only `deferred` Features open.

## Retro and release

Milestone, nothing open: `/retro --milestone <M> --post` (`deliver.retro.enabled`; `deliver.retro.model`; `--no-retro`; once per release), then the release pull request to the default branch (never merged), with `Retro: <url>`.

## Waiting and ends

- Handed-over PRs: polled/60 s to `handoverMinutes`.
- Blockers: polled/60 s to `waitMinutes`.
- Red base: rerun once, else `[Bug] fix: <base> is red` goes first; max 2 per run.
- Rate limit: wait, max 3 in a row.
- Token: `DELIVER_SESSION_TOKEN` or the App (`DELIVER_APP_ID`, `DELIVER_APP_KEY_FILE` or `DELIVER_APP_KEY_COMMAND`); the merge uses your login. [Setup](https://gravionlabs.github.io/skills/guides/machine-setup).
- Stop: Ctrl-C or `stop` file; rerun resumes. `.worktrees/wt-<nr>` goes after a merge; Windows: `taskkill /T`.

| Exit | Meaning                        |
| :--- | :----------------------------- |
| 0    | `done`                         |
| 2    | `blocked`                      |
| 3    | `waiting for a handed-over PR` |
| 5    | `failed` (harness)             |
| 130  | stopped                        |

## Output and events

`${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/` (`DELIVER_STATE_DIR`; `state-dir.mts`), `runs.jsonl` index in root, old runs `migrate-run-data.mts`; its log `loop.log`; OSC 7501 (ADR 0007; `DELIVER_PROGRAM_STATUS=0` off); agent-events (`<run>.jsonl`, `AGENT_EVENTS_DIR`). Event contract: profile `deliver@2`, fields under `deliver`, `reason` and `text` of handover and aside on top, reason codes prefixed `deliver.` (`reasonCode` in `events.mts`). Within `v` 1 fields are only added. Rows also have `repo`.

| `type`                            | Fields under `deliver`                             |
| :-------------------------------- | :------------------------------------------------- |
| `deliver.merged`                  | `issue`, `pr`, `risk`, `raised`                    |
| `deliver.handover`                | `issue`, `pr`                                      |
| `deliver.aside`                   | `issue`, `pr`, `hold`                              |
| `deliver.queued`                  | `issue`, `head`, `raised`                          |
| `deliver.gate`                    | `issue`, `gate`, `result`, `reason`, `ms`, `calls` |
| `deliver.rerun`                   | `issue`, `head`, `why`, `runs`                     |
| `deliver.sessions`                | `running`, `limit`                                 |
| `deliver.milestone.done`          | `milestone`, `merged`, `aside`, `pr`               |
| `deliver.triage.started`, `.done` | `case`, `issue`, `action`                          |

`deliver.session` (additive): once per worker, after its `deliver.worker`, once its id is known (`claude`: stream `init`; `copilot`: `--session-id`), `deliver`: `{ handle, session: { harness, id, cwd } }`.

`ci.publish.ok`, `ci.publish.failed`: `Get-PublishState.ps1 -Events`.
