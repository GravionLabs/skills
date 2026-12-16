# Old loop

Until #1774; the command deliver-loop (`scripts/deliver-loop.mts`) runs the [new loop](loop.md). Start:

```powershell
node <skill-dir>/scripts/deliver-loop-old.mts --milestone M<nnn>
```

One issue: `--issues <nr>`. Gates: [gates.md](gates.md). Host verbs: [host-verbs.md](../../host-poimen/references/host-verbs.md). Orchestrators: [orchestration.md](orchestration.md).

## Flags and settings

One selection, else exit 64 (not `--clean`). Flags win over `deliver` config keys. `machineSessions`, `maxLoad`, `workerEnv` also from the [machine config](machine-config.md) `$XDG_CONFIG_HOME/gravionlabs/deliver.json`.

| Flag                         | Key               | Default           | Meaning                         |
| :--------------------------- | :---------------- | :---------------- | :------------------------------ |
| `--milestone <M>`            |                   |                   | PBIs, Bugs; `next`: in order    |
| `--feature <nr>`             |                   |                   | PBIs, Bugs below the Feature    |
| `--issues <nr,…>`            |                   |                   | those issues                    |
| `--objective [<o>/<r>#<nr>]` |                   |                   | bare: `objective-next`          |
| `--base`                     | `base`            | `release/next`¹   | base branch                     |
| `--tracker`                  | `tracker`         | `github`          | `scripts/tracker/<name>.mts`    |
| `--harness`                  | `harness`         | `claude`          | `claude` or `copilot`           |
| `--max`                      |                   | 0 (no cap)        | most issues of the run          |
| `--parallel`                 | `parallel`        | 2                 | sessions per repo and base      |
| `--max-sessions`             | `maxSessions`     | 3                 | cap across an Objective         |
| `--machine-sessions`         | `machineSessions` | 4                 | slots of all loops; 0: off      |
| `--max-load`                 | `maxLoad`         | 1.5               | per-core load to start; 0: off  |
| `--model`, `--review-model`  |                   |                   | refused (exit 64): set `models` |
| `--review-harness`           | `review`          | implementer's     | `{model,harness,effort}`        |
| `--session-minutes`          |                   | 90                | session (app token: < 60)       |
| `--merge-minutes`            |                   | 30                | wait: checks, merge queue       |
| `--handover-minutes`         | `handoverMinutes` | 120               | hand-overs; 0: exit 3 at once   |
| `--wait-minutes`             | `waitMinutes`     | 120               | blockers; 0: exit 2 at once     |
| `--dry-run`                  |                   |                   | print the order only            |
| `--repair`                   |                   |                   | only the repair phase           |
| `--clean`                    |                   |                   | remove old worktrees            |
| `--ignore-blockers`          |                   |                   | skip `blocked-by`, `Requires:`  |
| `--allow-no-required-checks` | `noChecks`        |                   | base without required checks    |
| `--trust-authors`            |                   |                   | any author's issues             |
| `--no-retro`                 | `retro`           | off               | `{ enabled, model }`            |
|                              | `requireReady`    | `false`           | only a valid ready mark starts  |
|                              | `protectedPaths`  | see below         | a hit is handed over            |
|                              | `verifierPaths`   | verifier-paths.md | a hit: `strong` review          |
|                              | `baselinePaths`   | verifier-paths.md | raised: `strong` review         |
|                              | `testPaths`       | test-paths.json   | test-signals.md                 |
|                              | `workerEnv`       |                   | worker env; no `DELIVER_*`      |

¹ `release/next` for `--milestone` and `--feature`, else the default branch.

- `review.issueNote` (default `false`): the review summary on the issue too.
- `protectedPaths` default: `.github/`, `.claude/`, the config directory, package manifests; a manifest with only dependency changes is no hit (`protected-paths.mts`). `protectedPaths` and `noChecks` are read at the merge base.
- `noChecks` (no CI): only then a PR without a reported check merges ([gates](gates.md)).
- `localFullSuite` (default `false`, read by `/deliver`): `true` runs the full suite before the PR.
- Unknown `deliver` keys: ignored; `DELIVER_MIN_*` is read as `DELIVER_*` (warning).

`machineSessions`: one lock file per slot in `$XDG_STATE_HOME/agent-events/slots`; none free: `waiting for a machine slot`. `maxLoad` (1-minute load) exceeded: `waiting for load`.

## Repair phase

A run first repairs red, conflicting, `agent:handover` PRs (`<type>/<nr>-…`), new budget each. Foreign commits, `needs-decision`: listed.

## Flow

`leafStep` (`scripts/leaf.mts`, [leaf driver](orchestration.md#leaf-driver)) delivers each issue. Calls return `start-worker`, `wait-any` or `end`. By hand: `step.mts leaf <nr> --run <run>`. `--report`: `report.md` (flow, cost).

```mermaid
stateDiagram-v2
  [*] --> implement: start, no open PR
  [*] --> gate: start, open PR
  [*] --> merged: start, merged PR
  implement --> gate: PR open
  fix --> gate: PR pushed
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

- Gate ([`project-gate`](gates.md)) red or `timeout`: fix round with the output.
- Start: the tracker decides (ADR 0016). Review: fresh worktree at the head, `--no-comment`, round 2+ `--previous` (rubric blocks only if named or changed); none on a guard handover.
- `approve`: merges only the reviewed commit; later pushes hand over. Red check: one rerun, then fix.
- `merge_queue` base: queues the reviewed commit, one PR at a time, up to `--merge-minutes` (over the queue's 20). Removed (red check, conflict): an `update` round; else set aside (`owner-decides`). New runs wait for it.
- `changes`: fix round with `--review-file`; max 4 per issue and run (conflict or queue removal: 3 `update`; red check alone: 2 `red`; [ADR 0027]), rounds 3–4 a tier up, a fifth is `needs-decision`.
- No worker result: one retry; `blocked`: its question is handed over. Harness failure (exit ≠ 0) waits 5, 15, 60 min; the fourth in a row ends the run (exit 5).
- Merge closes the issue. Several open PRs: hand over.
- Unpushed workflow commit: `workflow-push` (`owner-decides`), branch, commit, push (#1569).

An unmerged end's comment starts with its `class`: `owner-merges`, `owner-decides`, `failed`, `refused` (no comment).

## Risk and labels

- Level: `Level:` of the PR's `## Risk`, at least the issue's (ADR 0020); `high` if the diff has `.github/workflows/`, `.github/actions/` or `CODEOWNERS` (#1757). No level: hand over (ADR 0022); `high` merges get a comment.
- Ready issue: merged within plan (#1427); higher level adds `risk-raised`.
- Review: role `review`; `risk` uses `models.reviewByRisk`; `strong` over the floor (protected path, [verifier file, raised baseline](verifier-paths.md), 400 lines, 15 files, 40,000 chars, [no test or a late test change](test-signals.md)); `low` on `fast`: light ([ADR 0027]); `high`: [second review](second-review.md).
- Never started (the reason): `needs-decision`, `needs-refinement`, `interactive`, `release-test`, `decision:<type>`.
- Only the loop writes `agent:handover` (ADR 0017); no mark authorizes a merge (ADR 0013).
- One comment per first-line marker (`<!-- deliver-handover: … -->`).

[ADR 0027]: https://github.com/GravionLabs/skills/blob/main/docs/adr/0027-fix-round-cap-and-fast-tier.md

## Models

Key `models`: `tiers.<harness>.<fast|standard|strong>`, `roles.<role>`, `effort.<tier>`. Roles: orchestrator, triage, planner, implement, review, retro, release. Print: `scripts/resolve-model.mts <role> --json`. `results.jsonl`: `model`, `tier`, `effort`, `risk`, `reviews`, `phases`.

## Objective run

`--objective <o>/<r>#<nr>`: one frontier over repositories, each in a clone. Unit: the milestone of open, not `deferred` Features; starts once its `Requires:` hold. Folder `<events dir>/deliver/<run>/<owner>/<repo>/`; `partly released` (exit 0): only `deferred` Features open.

## Retro and release

No open issue in the milestone: `/retro --milestone <M> --post` (`deliver.retro.enabled`; `deliver.retro.model`; `--no-retro`; once per release), then the never-merged release pull request to the default branch, with `Retro: <url>`.

## Waiting and ends

- Handed-over PRs: polled/60 s to `handoverMinutes`. Blockers: to `waitMinutes`.
- Red base: one rerun, else `[Bug] fix: <base> is red` goes first, no ready mark (ADR 0025); max 2 per run.
- Rate limit: wait, max 3×. HTTP 500/502–504, no answer: reads and App token repeat 3 times, writes never.
- Token: `DELIVER_SESSION_TOKEN` or App (`DELIVER_APP_ID`, `DELIVER_APP_KEY_FILE` or `DELIVER_APP_KEY_COMMAND`); the merge uses your login. App: Contents, Pull requests, Issues, Workflows read and write; 422: mints again without Workflows (logged). [Setup](https://gravionlabs.github.io/skills/guides/machine-setup).
- Stop: Ctrl-C or `stop` file; rerun resumes. Merge removes `.worktrees/wt-<nr>`; Windows: `taskkill /T`.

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
