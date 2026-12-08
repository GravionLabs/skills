# Loop

`node <skill-dir>/scripts/deliver-loop.mts <selection>` runs `/deliver` once per ready issue in a fresh session, has `deliver-review` review each pull request, merges it after an `approve` and closes the issue. Gates: [gates.md](gates.md). Host verbs: [host-verbs.md](../../host-poimen/references/host-verbs.md). Sessions of an orchestrator: [orchestration.md](orchestration.md).

## Flags and settings

One selection, else exit 64 (`--clean` needs none). A flag wins over the `deliver` config key. `machineSessions`, `maxLoad`, `workerEnv` also come from the [machine config](machine-config.md) `$XDG_CONFIG_HOME/gravionlabs/deliver.json`.

| Flag                         | Key               | Default                | Meaning                                       |
| :--------------------------- | :---------------- | :--------------------- | :-------------------------------------------- |
| `--milestone <M>`            |                   |                        | open PBIs, Bugs of M; `next`: all in order    |
| `--feature <nr>`             |                   |                        | open PBIs, Bugs below the Feature             |
| `--issues <nr,…>`            |                   |                        | those issues                                  |
| `--objective [<o>/<r>#<nr>]` |                   | bare: `objective-next` | an Objective across repositories              |
| `--base`                     | `base`            | `release/next`¹        | base branch                                   |
| `--tracker`                  | `tracker`         | `github`               | `scripts/tracker/<name>.mts`                  |
| `--harness`                  | `harness`         | `claude`               | `claude` or `copilot`                         |
| `--max`                      |                   | 0 (no cap)             | most issues of the run                        |
| `--parallel`                 | `parallel`        | 2                      | sessions at once per repository and base      |
| `--max-sessions`             | `maxSessions`     | 3                      | cap across the repositories of an Objective   |
| `--machine-sessions`         | `machineSessions` | 4                      | slots of all loops of the machine; 0: off     |
| `--max-load`                 | `maxLoad`         | 1.5                    | load per core limit for a start; 0: off       |
| `--model`, `--review-model`  |                   |                        | refused (exit 64): set `models`               |
| `--review-harness`           | `review`          | the implementer's      | `{ model, harness, effort, issueNote }`       |
| `--session-minutes`          |                   | 90                     | one session (below 60 with an app token)      |
| `--merge-minutes`            |                   | 30                     | wait for checks, then `checks did not finish` |
| `--handover-minutes`         | `handoverMinutes` | 120                    | wait for handed-over PRs; 0: exit 3 at once   |
| `--wait-minutes`             | `waitMinutes`     | 120                    | wait for blockers; 0: exit 2 at once          |
| `--dry-run`                  |                   |                        | print the order, start nothing                |
| `--repair`                   |                   |                        | only the repair phase                         |
| `--clean`                    |                   |                        | remove worktrees of earlier runs              |
| `--ignore-blockers`          |                   |                        | ignore `blocked-by` and `Requires:`           |
| `--allow-no-required-checks` |                   |                        | accept a base without required checks         |
| `--trust-authors`            |                   |                        | issues of authors without write access        |
| `--no-retro`                 | `retro`           | off                    | `{ enabled, model }`                          |
|                              | `requireReady`    | `false`                | only a valid ready mark starts                |
|                              | `protectedPaths`  | see below              | a hit is handed over                          |
|                              | `workerEnv`       |                        | env of workers; `DELIVER_*` refused           |

¹ `release/next` for `--milestone` and `--feature`, else the default branch.

- `review.issueNote` (default `false`) writes the review summary on the issue too. `review.model` defaults to the role `review`.
- `protectedPaths` default: `.github/`, `.claude/`, the config directory, package manifests; a manifest that changes only dependencies is no hit (rules in `protected-paths.mts`). `protectedPaths` is read from the config at the merge base.
- `localFullSuite` (default `false`) is read by `/deliver`: `true` runs the full suite before the pull request.
- Unknown `deliver` keys are ignored and `DELIVER_MIN_*` is read as `DELIVER_*`, each with a warning.

`machineSessions` is the pool of all loops on this machine: one lock file per slot in `$XDG_STATE_HOME/agent-events/slots` taken after the repository slot, freed at the session's end. A dead process's lock is reused. No free slot: it logs `waiting for a machine slot` and waits.

`maxLoad`: before a session starts, the 1-minute load average per core must not be above it, else the loop logs `waiting for load` each minute and waits; running sessions stay.

## Repair phase

A run first repairs its open pull requests (`<type>/<nr>-…`) that are red, conflicting or `agent:handover`, each with a fresh budget. Foreign commits, `needs-decision`: listed. `--repair`: only this.

## Flow

`leafStep` (`scripts/leaf.mts`, [leaf driver](orchestration.md#leaf-driver)) delivers each issue in every mode. Each call reads events and tracker and returns one action: `start-worker`, `wait-any` or `end`. By hand: `step.mts leaf <nr> --run <run>`. `--report` writes `report.md` (flow and cost).

```mermaid
stateDiagram-v2
  [*] --> implement: start, no open pull request
  [*] --> review: start, open pull request
  [*] --> merged: start, merged pull request
  implement --> review: pull request open
  review --> fix: changes (fix round left)
  fix --> review: pull request pushed
  review --> merge: approve, guard pass
  merge --> fix: conflict, or a check red on the pull request and not on the base (fix round left)
  merge --> merged: merge-approved pass
  implement --> ended: question, failure, refused start
  fix --> ended: question, failure, refused start
  review --> ended: fifth fix round, failure, guard, refused start
  merge --> ended: fifth round, failure, guard
  merged --> [*]
  ended --> [*]: class
```

- Start: the tracker alone decides (ADR 0016). Review: fresh worktree at the head, `--no-comment`, from round 2 `--previous` (rubric blocks only where named or changed); none if the guard hands over.
- `approve`: only the reviewed commit merges; a later push hands over. A red check: failed jobs rerun once, then a fix round.
- `changes`: fix round with `--review-file`; at most 4 per issue and run (a conflict: 3 `update` rounds; a red check alone: 2 `red`), rounds 3 and 4 a tier up, a fifth sets aside as `needs-decision`.
- A worker without result gets one retry; `blocked` hands over with its question. A harness failure (exit ≠ 0, no `result:`) waits 5, 15, 60 min; the fourth in a row ends the run (exit 5).
- After its merge the flow closes the issue. Several open pull requests: hand over.
- The App has no `workflows` permission. A session that leaves a workflow commit unpushed on its branch hands over as `workflow-push` (`owner-decides`), with branch, commit and push command (#1569).

An end without a merge has a `class`, the start of its hand-over comment: `owner-merges`, `owner-decides`, `failed`, `refused` (no comment).

## Risk and labels

- Level: `Level:` of `## Risk` of the pull request, at least the issue's (ADR 0020). None: handed over.
- No level hands over (ADR 0022, #1459): it sets the review tier and `risk-raised`; a merge at `high` gets a comment.
- Ready issue: merged within its plan (#1427); a level above the issue's adds `risk-raised`.
- Review tier: role `review`; `risk` uses `models.reviewByRisk`; `strong` over the floor (protected path, 400 lines, 15 files, 40,000 characters); `low` on `fast`: light.
- Never started: a label `needs-decision`, `needs-refinement`, `interactive`, `release-test` or `decision:<type>`; it is the reason.
- Only the loop writes `agent:handover` (ADR 0017). A mark never authorizes a merge (ADR 0013).
- One comment per marker, on the first line (`<!-- deliver-handover: … -->`).

## Models

Key `models`: `tiers.<harness>.<fast|standard|strong>`, `roles.<role>`, `effort.<tier>`. Roles: orchestrator, triage, planner, implement, review, retro, release. The implementer tier: the issue's `Tier:` line, else `standard`. `scripts/resolve-model.mts <role> [--tier] [--risk] [--harness] [--json]` prints it. `results.jsonl`: `model`, `tier`, `effort`, `risk`, `reviews`, `phases`.

## Objective run

`--objective <o>/<r>#<nr>` works one frontier over repositories, each in a clone (`scripts/objective-run.mts`). A unit is the milestone of open, not `deferred` Features; it starts when its `Requires:` hold (polled/60 s). `--dry-run`: plan. Folder `<events dir>/deliver/<run>/<owner>/<repo>/`, `stop` file stops it. The last line `partly released` (exit 0): only `deferred` Features are open.

## Retro and release

With `--milestone`, once nothing is open: `/retro --milestone <M> --post` (`deliver.retro.enabled`, default `false`; `deliver.retro.model`; `--no-retro`; once per release), then the release pull request into the default branch, never merged, with `Retro: <url>`. `release/next` is cut if missing.

## Waiting and ends

- Handed-over pull requests: polled every 60 s to `handoverMinutes`; a conflict gets one repair.
- Blockers: polled every 60 s to `waitMinutes`.
- Red base: rerun once, else `[Bug] fix: <base> is red` goes first; at most 2 per run.
- Rate limit: wait, at most 3 in a row.
- Token: `DELIVER_SESSION_TOKEN` or the App (`DELIVER_APP_ID`, `DELIVER_APP_KEY_FILE` or `DELIVER_APP_KEY_COMMAND`); the merge uses your login. Setup: [guide](https://gravionlabs.github.io/skills/guides/machine-setup).
- Stop: Ctrl-C or `stop` file; run again to resume. `.worktrees/wt-<nr>` goes after a merge; Windows: `taskkill /T`.

| Exit | Meaning                        |
| :--- | :----------------------------- |
| 0    | `done`                         |
| 2    | `blocked`                      |
| 3    | `waiting for a handed-over PR` |
| 5    | `failed` (harness)             |
| 130  | stopped                        |

## Output and events

Run data: `${XDG_STATE_HOME:-~/.local/state}/gravionlabs/deliver/<owner>/<repo>/<run>/` (`DELIVER_STATE_DIR`; `state-dir.mts`), `runs.jsonl` index in root, old runs `migrate-run-data.mts`; log `loop.log` there; OSC 7501 (ADR 0007; `DELIVER_PROGRAM_STATUS=0` off); agent-events (`<run>.jsonl`, `AGENT_EVENTS_DIR`). Event contract: profile `deliver@2`, fields under `deliver`, `reason` and `text` of handover and aside on top, reason codes prefixed `deliver.` (`reasonCode` in `events.mts`). Fields are only added within `v` 1

| `type`                            | Fields under `deliver`                       |
| :-------------------------------- | :------------------------------------------- |
| `deliver.merged`                  | `repo`, `issue`, `pr`, `risk`, `raised`      |
| `deliver.handover`                | `repo`, `issue`, `pr`                        |
| `deliver.aside`                   | `repo`, `issue`, `pr`, `hold`                |
| `deliver.gate`                    | `repo`, `issue`, `gate`, `result`            |
| `deliver.sessions`                | `repo`, `running`, `limit`                   |
| `deliver.milestone.done`          | `repo`, `milestone`, `merged`, `aside`, `pr` |
| `deliver.triage.started`, `.done` | `repo`, `case`, `issue`, `action`            |

`ci.publish.ok`, `ci.publish.failed`: `Get-PublishState.ps1 -Events`.
