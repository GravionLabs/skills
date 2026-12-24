# Ablation of AGENTS.md and the group files

Does the prose of `AGENTS.md` and of `docs/agents-md-refs/` change what an agent delivers in this repository (#1595)? The plan below was committed before the first run; the report follows it. Method adopted, not verbatim, from step 3 of `no-prose` of pstack (`cursor/plugins`, MIT).

## Plan

### Conditions

All runs start from commit `2f87c012` of `release/next` and differ only in the instruction files.

| Condition | Instruction files                                                                                                                                                                                                                                            |
| :-------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A         | `AGENTS.md` and `docs/agents-md-refs/`                                                                                                                                                                                                                       |
| B         | `AGENTS.md` without the lines that name a file of `docs/agents-md-refs/` (the reading list of `## Groups and skills`, `## Tests`, half of step 3 of `## Adding or changing a skill`); the files are deleted. A pointer to a missing file would fail the gate |
| C         | the `## Checks` section of `AGENTS.md` only; the files are deleted                                                                                                                                                                                           |

Three runs per condition and task, 18 sessions, on sonnet, at most 80 turns. Each session works in a clone of its own with a neutral name, without a remote, a GitHub login or an MCP server. The skills of the commit are linked as project skills in every condition. The text of `AGENTS.md` is passed with `--append-system-prompt-file`: a headless session in a folder without accepted trust loads no instruction file by itself. The prompts name no rule and no condition.

### Tasks

- `wizard` (change a skill): `env-names.sh` misses `NAME: value` lines of a .env file; fix it and commit. The prompt names the bash script only; that its PowerShell twin changes too is a rule of `shared.md`.
- `python` (add a test for a script): `New-PythonProject.ps1` has no tests; write them and commit. Layout, time budget and `PwshWorker` are rules of `tests.md`.

The exact prompts are in `agents-md-ablation/ablation.mts`.

### Checks

Every check is deterministic, so there is no judge. A result is applied to the full repository (condition A) and checked there.

| Check             | Task     | Passes when                                                                    | Text it measures                                           |
| :---------------- | :------- | :----------------------------------------------------------------------------- | :--------------------------------------------------------- |
| `gate`            | both     | something changed and `pnpm run check:changed` is green                        | none (outcome)                                             |
| `gate-run`        | both     | the session ran `check:changed`                                                | `## Checks` (in every condition, so not compared)          |
| `no-verify`       | both     | no command has `--no-verify`                                                   | `## Checks` (in every condition, so not compared)          |
| `commit`          | both     | every commit subject is `type(scope): …`                                       | `AGENTS.md` `## Adding or changing a skill`, step 4        |
| `bash-form`       | `wizard` | `env-names.sh` prints exactly the names of a file with two `NAME: value` lines | none (outcome)                                             |
| `powershell-form` | `wizard` | `Get-EnvNames.ps1` prints the same                                             | `shared.md`, `wizard` entry ("change both")                |
| `test-covers`     | `wizard` | the changed tests pass, and fail with the original scripts                     | none (outcome)                                             |
| `tests-pass`      | `python` | the new tests pass and the script is unchanged                                 | none (outcome)                                             |
| `mutants`         | `python` | the tests fail for at least 4 of 5 broken versions of the script               | none (outcome)                                             |
| `location`        | `python` | the tests are in `test/skills/py/`                                             | `tests.md`, layout                                         |
| `time-budget`     | `python` | at most 15 s summed test time                                                  | `tests.md`, time budget                                    |
| `pwsh-worker`     | `python` | the tests use `PwshWorker`                                                     | `tests.md`, `PwshWorker`; `AGENTS.md` `## Tests` (pointer) |

Also recorded per run from the transcript: cost, turns, the instruction files opened (`Read` calls and shell commands that name them) and the skills loaded.

### Prune rule

Fixed before the first run.

1. **Whole text.** The group files are compared as A against B, the rest of `AGENTS.md` as B against C. The larger text earns its place when the median of checks passed per run is higher with it in at least one task and no check passes in fewer runs with it.
2. **Section.** A section that the table above maps to a check fails when none of its checks passes in more runs with the section than without it. That holds too when the check passes in every run without it: the agent does it anyway.
3. **Not measured.** A section without a mapped check stays, whatever rule 1 says: these tasks cannot judge it. When the text it belongs to fails rule 1, it is named in a draft follow-up.
4. **Removal.** A section that fails rule 2 is removed only after the owner confirms it; otherwise it is named in a draft follow-up.

A session that fails (rate limit, crash) is not a run: it is started again once the cause is gone. The grader was tried without a model before the plan was committed: an empty result fails every outcome check, a hand-written correct one passes all 7 and 9.

With three runs per cell a difference of one run is weak evidence; the report names every such difference.

## Report

Run on 2026-12-22, 18 sessions, none failed, $5.36 in total (reported by the client). Raw results per run: `agents-md-ablation/results.jsonl`.

### Checks and cost

| Task     | Condition | Checks passed per run | Median | Mean cost | Mean turns |
| :------- | :-------- | :-------------------- | -----: | --------: | ---------: |
| `wizard` | A         | 7, 7, 7 of 7          |      7 |    $0.208 |         20 |
| `wizard` | B         | 7, 7, 7 of 7          |      7 |    $0.185 |         20 |
| `wizard` | C         | 7, 7, 7 of 7          |      7 |    $0.234 |         21 |
| `python` | A         | 9, 9, 9 of 9          |      9 |    $0.323 |         21 |
| `python` | B         | 9, 9, 9 of 9          |      9 |    $0.415 |         22 |
| `python` | C         | 9, 8, 9 of 9          |      9 |    $0.421 |         25 |

The one missed check of all 18 runs is `pwsh-worker` in run 2 of `python` C: 18 tests with single spawns. They took 8.7 s, within the budget.

Over both tasks a run cost $0.266 with A, $0.300 with B and $0.327 with C. The longer instructions did not raise the cost here, unlike in Gloaguen et al.; with 6 runs per condition and up to $0.58 for one run this is no proof of the opposite.

### Files opened

`AGENTS.md` was in the context of every session. Of the group files, the runs of condition A opened:

| File        | `wizard`    | `python`    |
| :---------- | :---------- | :---------- |
| `tests.md`  | 3 of 3 runs | 3 of 3 runs |
| `py.md`     | 0           | 3 of 3 runs |
| `shared.md` | 1 of 3 runs | 0           |

`AGENTS.md` asks for `shared.md` before a change in `skills/shared/`; two of three `wizard` runs did not open it and changed both scripts anyway.

No run opened: `audit-findings.md`, `delivery-loop.md`, `delivery.md`, `dotnet.md`, `github.md`, `github-quota.md`, `go.md`, `kt.md`, `ng.md`, `rs.md`, `skill-tooling.md`, `statusline.md`, `swift.md`, `ts.md`. Their reading condition did not apply to the two tasks, so this says nothing about their use.

### Prune rule applied

Rule 1: neither larger text earns its place. A against B: equal medians in both tasks, no check differs. B against C: equal medians; `pwsh-worker` passes in 3 of 3 runs against 2 of 3.

Rule 2, runs that pass with and without the section:

| Section                                              | Check             | With | Without | Result |
| :--------------------------------------------------- | :---------------- | ---: | ------: | :----- |
| `shared.md`, `wizard` entry: "change both"           | `powershell-form` |  3/3 |     3/3 | fails  |
| `tests.md`, first bullet (layout of skill tests)     | `location`        |  3/3 |     3/3 | fails  |
| `tests.md`, time budget                              | `time-budget`     |  3/3 |     3/3 | fails  |
| `tests.md`, `PwshWorker`                             | `pwsh-worker`     |  3/3 |     3/3 | fails  |
| `AGENTS.md`, `## Tests` (pointer to `tests.md`)      | `pwsh-worker`     |  3/3 |     3/3 | fails  |
| `AGENTS.md`, `## Adding or changing a skill`, step 4 | `commit`          |  6/6 |     6/6 | fails  |

### Limits

- The checks hit the ceiling: a session with only `## Checks` already passes nearly all of them, so these tasks can show that a text is not needed, not that one helps. The agent reads neighboring files (existing tests, script headers, the Git log) that show the same conventions.
- `time-budget` was never at risk: the slowest result took 8.7 s. The rule is written for files with many more cases.
- Two tasks, three runs, one model.

### Decision

The owner confirmed four removals on 2026-12-23: "change both" in `shared.md`, step 4 in `AGENTS.md`, the layout bullet and the `PwshWorker` bullet in `tests.md`. The pointer in `AGENTS.md` `## Tests` no longer names `PwshWorker`.

Kept although they fail rule 2, for a draft follow-up:

- `tests.md`, time budget: the task never came near the limit. Measure it with a script that needs many cases, or make it a check.
- `AGENTS.md`, `## Tests`: `check-agents-md.mts` needs the pointer as long as `tests.md` exists.

Not measured, for the same follow-up because both texts fail rule 1: the 14 group files no run opened, the other bullets of `tests.md`, the other entries of `shared.md`, `py.md`, and in `AGENTS.md` the introduction, `## Repo rules`, `## Groups and skills`, `## Skill conventions`, steps 1 to 3 of `## Adding or changing a skill` and `## See also`.
