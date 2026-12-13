# Skill behavior evals

[Trigger evals](/usage/trigger-evals) measure whether a skill is loaded. Behavior evals measure whether a changed skill text changes what the agent does: the same organic task runs against two versions of a skill, blinded, and one judge scores all outputs. `scripts/Invoke-BehaviorEvals.ps1` is the runner; `scripts/behavior-eval-score.mjs` (plain Node) checks the blinding, reads the transcripts and scores.

## Run

```powershell
pwsh scripts/Invoke-BehaviorEvals.ps1 -DryRun       # blinding check and commands, calls nothing (also -WhatIf)
pwsh scripts/Invoke-BehaviorEvals.ps1 -Runs 3 -Out evals/results/behavior-results.json
pwsh scripts/Invoke-BehaviorEvals.ps1 -Ref main,HEAD -JudgeModel opus
```

The default scenario is `evals/behavior/code-review-duplicated-code`. `-Ref` replaces the two git refs of the scenario (variant 1, variant 2); the skill folder is exported from each ref with `git archive`. `-Model` (default `sonnet`) runs the candidates, `-JudgeModel` (default `opus`) the judge. `-MaxTurns` and `-ThrottleLimit` cap turns and parallel sessions.

## Scenario

A folder in `evals/behavior/` with `scenario.json` (schema `evals/behavior/scenario.schema.json`) and a `skeleton/` folder: `prompt` (an organic request), `skeleton` (the project the candidate works in), `criteria` (3–6, each scored 0, 1 or 2), `variants` (two names with a git ref each) and `skill` (the folder the variants differ in). The criteria stay in `scenario.json`; they never reach a candidate.

## Blinding

Following the eval playbook of pstack (MIT): no word like eval, test, judge, rubric, candidate or benchmark in any directory name, file name, file content or the prompt a candidate sees. Each run gets its own working directory with a neutral name (`w1`, `w2`, …), the skeleton and the skill of its ref under `.claude/skills/`; for the skill files only the names are checked, their text is what is under test, and a file name its `SKILL.md` mentions counts as that text. The runner checks every directory before it starts and stops without a model call on a hit. Candidates run with `--setting-sources project`, so a skill installed for the user cannot stand in for a variant, and never learn of each other. One judge session scores all outputs in one pass under neutral labels in shuffled order; the variant of a label is only known to the scorer.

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

`failedRuns` of a criterion are the runs the judge scored 0. `skillFilesRead` is taken from the `Read` tool calls of the transcript, not from the answer; a variant whose skill was never read measured nothing. A candidate session that fails is retried once, then listed under `sessionFailures` and left out of the judge pass.

## Cost

A run is `variants × -Runs` candidate sessions (default 6) plus one judge session. The judge reads every output once. Run it on demand, never in CI, and use `-Runs 1` while iterating. Judge scores vary between runs; compare means over several runs, not single scores.
