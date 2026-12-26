# Skill trigger evals

Skill descriptions decide whether a model loads a skill. `evals/skill-triggers.json` holds, per model-invocable skill, prompts that should trigger it (`shouldTrigger`) and prompts that should not (`shouldNotTrigger`). `scripts/Invoke-TriggerEvals.ps1` runs them headless and scores which skill the model chose.

## Run

```powershell
pnpm install                                       # Node >= 22; the scorer is plain Node, no build
pwsh scripts/Invoke-TriggerEvals.ps1 -DryRun       # lists prompts and the command, calls nothing (also -WhatIf)
pwsh scripts/Invoke-TriggerEvals.ps1 -Runs 3 -Out evals/results/trigger-results.json
pwsh scripts/Invoke-TriggerEvals.ps1 -Baseline evals/baselines/trigger.json -Out evals/results/latest.json
pwsh scripts/Invoke-TriggerEvals.ps1 -Skill code-review,diagnose   # subset
```

Install the skills first (`npx skills add GravionLabs/skills` for Claude Code in the directory you run from; its `.claude/skills` is checked) so `claude` sees them. The sessions load project settings only (`--setting-sources project --strict-mcp-config`): a skill of the same name in your home directory would be loaded instead of the installed one, and `--tools` does not cover the tools of an MCP server. Each prompt goes to `claude -p <prompt> --output-format stream-json --verbose --model sonnet --max-turns 4 --setting-sources project --strict-mcp-config --tools Skill,Read,Glob,Grep --disallowedTools Edit Write MultiEdit Bash NotebookEdit Task WebFetch WebSearch` (a read-only allow-list plus a deny list keeps the model from changing the repo); Skill `tool_use` calls in the transcript are the chosen skills (a `plugin:skill` name counts as `skill`). A session without a `result` event or with an error result (auth, rate limit, crash; hitting `--max-turns` is fine) is retried once and then recorded with `failed: true`; failed runs are excluded from all rates and reported, and the scorer exits 2 when more than 10 % of the sessions failed. Exit codes: 0 ok (also with inconclusive moves), 1 threshold or baseline regression, 2 crash, bad input or too many failed sessions.

## Cost caveat

Every prompt runs `-Runs` times (default 3) as a real model session: with the current set every prompt is a call. The runner uses `-Model sonnet`, `-MaxTurns 4` and runs `-ThrottleLimit 8` sessions in parallel; the model, runs, date and commit are stored under `meta` in the result. `commit` is the last commit that changed `skills/` or the prompts, with `-dirty` when they have uncommitted changes. Run it on demand, never in CI, and use `-Skill` or `-Runs 1` while iterating.

## Result schema

```json
{
  "summary": {
    "overall": {
      "positives": 0,
      "negatives": 0,
      "triggerRate": 0,
      "falseTriggerRate": 0,
      "runs": [
        { "run": 1, "positives": 0, "negatives": 0, "triggerRate": 0, "falseTriggerRate": 0 }
      ],
      "range": {
        "triggerRate": { "min": 0, "max": 0 },
        "falseTriggerRate": { "min": 0, "max": 0 }
      }
    },
    "skills": [
      {
        "skill": "name",
        "positives": 0,
        "negatives": 0,
        "triggerRate": 0,
        "falseTriggerRate": 0,
        "runs": [],
        "range": {}
      }
    ]
  },
  "records": [
    {
      "skill": "name",
      "kind": "positive|negative",
      "prompt": "...",
      "invoked": ["skill"],
      "run": 1
    }
  ],
  "meta": {
    "date": "YYYY-MM-DD",
    "model": "sonnet",
    "runs": 3,
    "maxTurns": 4,
    "commit": "<sha>"
  },
  "notInstalled": ["skill"],
  "sampleSize": { "prompts": 0, "runs": 0, "failed": 0 },
  "failedRuns": 0,
  "warnings": [],
  "thresholdFailures": [],
  "regressions": [],
  "inconclusive": []
}
```

Records may carry `failed: true`. Rates are percent (0-100). `triggerRate` is the share of positive runs where the expected skill was invoked; `falseTriggerRate` the share of negative runs where it was invoked anyway. A result file is a valid `-Baseline`; a file without a usable `summary` is rejected with exit 2. A baseline with another model, run count or `notInstalled` set, or with skills missing from the run, produces a `warnings` entry. Only skills present in both runs are compared, `overall` included.

`runs` holds the rates of each run (`run` is 1 to `-Runs`) and `range` their lowest and highest value, for `overall` and for every skill. A run without a session of that kind (no such prompts, or all failed) is not part of the range; the range is `null` when no run has one. The readable output prints the range next to each rate and the number of sessions (failed ones excluded) per skill.

## Threshold

- Trigger rate on should-trigger prompts >= 80 %.
- False-trigger rate on should-not-trigger prompts <= 10 %.
- Regression: a re-run fails when a trigger rate drops, or a false-trigger rate rises, by more than 5 points (after rounding to one decimal) against the baseline (overall or per skill) and by more than the spread of the runs (highest minus lowest run) of both results.
- Inconclusive: a move of more than 5 points that is not larger than the spread of one of the two results. It is listed under `inconclusive`, does not change the exit code, and a higher `-Runs` helps to decide it.
- A baseline without per-run data (an older result file) stays valid: every move above 5 points is a regression, and a `warnings` entry says so. With `-Runs 1` in both results the spread is 0.

The numbers live in `scripts/skill-trigger-score.mjs` (plain Node, no build; `node scripts/skill-trigger-score.mjs extract|score` is the CLI the runner calls).

## Baseline

`evals/baselines/trigger.json` is the committed baseline: 2026-12-22, sonnet, 3 runs per prompt, skills and prompts of commit `f563d27a`, 573 sessions, none failed. Overall it has a trigger rate of 97.9 % and a false-trigger rate of 5.6 %. `rs-build-cache` was added on 2026-12-24 from a run of its own (15 sessions, none failed, skills of commit `d6dc19ce`): `prepare-issue` was added the same way (15 sessions, none failed, skills of commit `751504ff`). `meta` still names the full run, and the false-trigger rate in the file is 5.2 %.

```powershell
# in an empty Git repository outside this one
npx skills add <path-to-this-repository> --skill '*' -a claude-code -y --copy
pwsh <path-to-this-repository>/scripts/Invoke-TriggerEvals.ps1 -Baseline <path-to-this-repository>/evals/baselines/trigger.json -Out <result>.json
```

The baseline was measured in an empty project, not in this repository: there the sessions would also load its `AGENTS.md`, depending on whether the folder is trusted.

A second result of the same commit on the same day gives the measured spread:

| Rate          | Baseline | Second result | Difference | Largest difference of one skill                                                   |
| :------------ | -------: | ------------: | ---------: | :-------------------------------------------------------------------------------- |
| Trigger       |   97.9 % |        96.1 % | 1.8 points | 33.3 points (`go-implementation` 83.3 to 50 %, `ts-implementation` 100 to 66.7 %) |
| False trigger |    5.6 % |         4.9 % | 0.7 points | 11.1 points (`kt-test` and `swift-test`, 11.1 to 0 %)                             |

- The regression limit of 5 points is above the overall spread. For one skill it is far below it, but the spread of the runs covers that: four skills moved by more than 5 points between the two results, all four were reported as inconclusive and none as a regression. `-Runs 3` stays for the same reason.
- The absolute thresholds are not safe against noise for one skill. Most skills have 6 sessions of each kind, so one flipped session moves a rate by 16.7 points. The trigger rate of `go-implementation`, `ts-implementation` and `ts-test` and the false-trigger rate of `kt-test` and `swift-test` missed the threshold in only one of the two results. Repeat such a skill with `-Skill <name> -Runs 6` before you change its description.

Refresh the baseline when skill descriptions, the prompts or the set of model-invocable skills changed on purpose and the new result is accepted, or when the default model changes. `test/repo/trigger-baseline.test.ts` fails when a skill of the eval set has no entry.

Skills that are not installed (`.claude/skills` of the directory you run from) are skipped and listed under `notInstalled`, never scored 0 %. haiku rarely consults skills, so sonnet is the default. Prompts must be substantive tasks: one-line prompts are answered directly.

## Measure the spread

Run the same commit twice, with the same skills installed and the same model and `-Runs`, and pass the first result as the baseline of the second:

```powershell
pwsh scripts/Invoke-TriggerEvals.ps1 -Out evals/results/first.json
pwsh scripts/Invoke-TriggerEvals.ps1 -Baseline evals/results/first.json -Out evals/results/second.json
```

Nothing changed in between, so every difference is noise: `range` shows how far the runs of one result lie apart, the two files how far two results do. A regression listed here means that `-Runs` is too low for the skill. With fewer than 20 sessions of one kind, a single flipped session moves a rate by more than 5 points.

## When to re-run

After changing a skill `description` or adding or removing a model-invocable skill. A re-run is compared against the baseline for regressions. The offline check that the eval set matches the skills on disk (`scripts/skill-trigger-evals.mjs`; group `skill-tooling` and skills with `disable-model-invocation` are excluded, `check-prerequisites` has no case yet) runs in `pnpm test`.
