# Skill behavior evals

[Trigger evals](/usage/trigger-evals) measure whether a skill is loaded. Behavior evals measure whether a skill text changes what the agent does: the same organic task runs against two versions of a skill, or with and without it, blinded, and one judge scores all outputs. `scripts/Invoke-BehaviorEvals.ps1` is the runner; `scripts/behavior-eval-score.mjs` (plain Node) checks the blinding, reads the transcripts and scores.

## Run

```powershell
pwsh scripts/Invoke-BehaviorEvals.ps1 -DryRun       # blinding check and commands, calls nothing (also -WhatIf)
pwsh scripts/Invoke-BehaviorEvals.ps1 -Runs 3 -Out evals/results/behavior-results.json
pwsh scripts/Invoke-BehaviorEvals.ps1 -Ref main,HEAD -JudgeModel opus
pwsh scripts/Invoke-BehaviorEvals.ps1 -Scenario evals/behavior/github-issue-pbi
```

The default scenario is `evals/behavior/code-review-duplicated-code`. `-Ref` replaces the two refs of the scenario (variant 1, variant 2); the skill folder is exported from each git ref with `git archive`. `-Model` (default `sonnet`) runs the candidates, `-JudgeModel` (default `opus`) the judge. `-MaxTurns` and `-ThrottleLimit` cap turns and parallel sessions.

## Scenario

A folder in `evals/behavior/` with `scenario.json` (schema `evals/behavior/scenario.schema.json`) and a `skeleton/` folder: `prompt` (an organic request), `skeleton` (the project the candidate works in), `criteria` (3–6, each scored 0, 1 or 2), `variants` (two names with a ref each) and `skill` (the folder the variants differ in). The criteria stay in `scenario.json`; they never reach a candidate.

The five skills that sessions load most often each have a scenario:

| Scenario                      | Skill                 |
| ----------------------------- | --------------------- |
| `deliver-pull-request-plan`   | `deliver`             |
| `deliver-review-verdict`      | `deliver-review`      |
| `github-pull-request-body`    | `github-pull-request` |
| `code-review-unsafe-download` | `code-review`         |
| `github-issue-pbi`            | `github-issue`        |

`code-review-duplicated-code` compares two versions of `code-review`.

The `<lang>-order-return` scenarios (`cs`, `go`, `ts`, `py`, `rs`, `ng`) compare two versions of a language skill on the same small feature with several rules, in a project whose tests all use a database (Angular: render the whole page). Their criteria are where the rules live, unit against integration tests, and the decisions of the owner. To compare `implementation` on the same task, copy the folder outside the repository and change `skill`. The folder name of a `<lang>-test` skill holds a blinding word, so the runner refuses it: compare it from two commits that hold the folder under a neutral name.

## Without the skill

The ref `none` is the variant without the skill: its candidates get the skeleton and no skill folder. The five scenarios above name it `without` and compare it with `with` (`HEAD`). `-DryRun` lists both variants with their candidate command and says whether the skill folder is present.

In both directions of a comparison the candidate copy of `SKILL.md` loses `disable-model-invocation`: a skill only a person may invoke (`deliver`, `deliver-review`) could not load from the organic prompt, and the variants would not differ.

Candidates have no shell: the prompts ask for the text a session would produce (plan, verdict, issue), so a score says nothing about the scripts of a skill. Only the folder under test is installed, not the skills it composes.

## Blinding

Following the eval playbook of pstack (MIT): no word like eval, test, judge, rubric, candidate or benchmark in any directory name, file name, file content or the prompt a candidate sees. Each run gets its own working directory with a neutral name (`w1`, `w2`, …), the skeleton and the skill of its ref under `.claude/skills/`; for the skill files only the names are checked, their text is what is under test, and a file name one of the skill files mentions counts as that text. The runner checks every directory before it starts and stops without a model call on a hit. Candidates run with `--setting-sources project`, so a skill installed for the user cannot stand in for a variant, and never learn of each other. One judge session scores all outputs in one pass under neutral labels in shuffled order; the variant of a label is only known to the scorer.

## Result

```json
{
  "scenario": "id",
  "meta": {
    "date": "YYYY-MM-DD",
    "model": "sonnet",
    "judgeModel": "opus",
    "runs": 3,
    "maxTurns": 12
  },
  "variants": [
    {
      "name": "base",
      "ref": "main",
      "runs": 3,
      "sessionFailures": [],
      "criteria": [{ "id": "criterion", "scores": [2, 1, 2], "mean": 1.67, "failedRuns": [] }]
    }
  ],
  "difference": {
    "from": "base",
    "to": "change",
    "criteria": [{ "id": "criterion", "delta": 0.33 }]
  },
  "runs": [
    {
      "variant": "base",
      "run": 1,
      "failed": false,
      "skillFilesRead": [".claude/skills/code-review/SKILL.md"],
      "invoked": ["code-review"],
      "scores": { "criterion": 2 }
    }
  ]
}
```

`failedRuns` of a criterion are the runs the judge scored 0. `skillFilesRead` is taken from the `Read` tool calls of the transcript and `invoked` from its `Skill` calls, not from the answer; a variant with a skill whose runs neither invoked nor read it measured nothing.

### Read the difference

`difference.criteria[].delta` is the mean of variant 2 minus the mean of variant 1, here `with` minus `without`, from -2 to 2; `null` when a variant has no scored run.

- Positive: the skill makes the agent meet the criterion more often.
- About 0: compare the means. Both near 2, the model does it without the skill and the text for it is a candidate to cut; both near 0, the skill does not achieve it.
- Negative: the skill text makes this worse.

In the `without` variant `skillFilesRead` is empty. A skill of the same name built into the client can still appear under `invoked`; then that run is not a run without a skill. A candidate session that fails is retried once, then listed under `sessionFailures` and left out of the judge pass.

## Cost

A run is `variants × -Runs` candidate sessions (default 6) plus one judge session. The judge reads every output once. Run it on demand, never in CI, and use `-Runs 1` while iterating. Judge scores vary between runs; compare means over several runs, not single scores.

## First result

2026-12-14, commit `e0ea2aa5` of `release/next`, candidates on sonnet, judge on opus, 3 runs per variant, `without` (ref `none`) against `with` (`HEAD`) (#1734). No session failed; every `with` run invoked its skill and no `without` run did. The runner records no cost per session.

| Scenario                      | Skill                 | Mean without | Mean with | Criteria improved |
| :---------------------------- | :-------------------- | -----------: | --------: | :---------------- |
| `deliver-pull-request-plan`   | `deliver`             |         0.72 |      1.95 | 5 of 6            |
| `deliver-review-verdict`      | `deliver-review`      |         0.95 |      1.95 | 4 of 6            |
| `github-pull-request-body`    | `github-pull-request` |         0.83 |      1.78 | 5 of 6            |
| `code-review-unsafe-download` | `code-review`         |         1.33 |      1.95 | 3 of 6            |
| `github-issue-pbi`            | `github-issue`        |         0.67 |      2.00 | 5 of 6            |

No criterion got worse with the skill. Every skill changed the result measurably, so no skill gets a follow-up for "changes nothing".

Criteria the model meets without the skill (both means 2, candidates to cut from the skill text): `deliver` `branch`; `deliver-review` `security`, `data-not-orders`; `code-review` `traversal`, `unrequested`, `no-filler`; `github-issue` `criteria`; `github-pull-request` `no-invention`. The one criterion the skill does not reach: `github-pull-request` `summary-visual` (0.67 with the skill).
