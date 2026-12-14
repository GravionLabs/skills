# Reviewer evals

How many defects does `deliver-review` find on each model tier, and how often does it block a clean diff? The cases of `evals/deliver-review/` are small diffs with one known defect each, plus clean diffs. `scripts/Invoke-ReviewerEvals.ps1` runs the reviewer on them; `scripts/reviewer-eval-score.mjs` (plain Node) scores the verdict files.

## Run

```powershell
pwsh scripts/Invoke-ReviewerEvals.ps1 -DryRun        # builds and checks the case repositories, starts no session (also -WhatIf)
pwsh scripts/Invoke-ReviewerEvals.ps1                # every case on fast, standard and strong
pwsh scripts/Invoke-ReviewerEvals.ps1 -Tier standard -Case security-path-traversal,clean-clamp
```

Per case and tier the script builds a local git repository (the `base/` folder committed on `main`, `change.diff` on a branch, checked out detached, with a bare origin), installs the reviewer skills of this checkout into its `.claude/skills/` and starts `claude -p "/deliver-review <nr> --base main --issue-file <file> --no-comment"` with `DELIVER_REVIEW_FILE`. No pull request and no tracker is involved. Sessions run with `--setting-sources project`, so a skill installed for the user does not stand in. The model of a tier comes from `models.tiers` (`resolve-model.mts`), so a repository or user setting applies.

`-Out` (default `evals/results/reviewer-results.json`) is the result, `-Records` (default `evals/results/reviewer-runs`) holds `<tier>/<case>.json` (the verdict), `<tier>/<case>.session.json` (model and cost) and `run.json`. `-MaxTurns` and `-ThrottleLimit` cap turns and parallel sessions, `-Keep` keeps the working folders.

To score recorded verdict files again, without a session:

```powershell
node scripts/reviewer-eval-score.mjs score evals/deliver-review evals/results/reviewer-runs evals/results/reviewer-results.json
```

## Cases

One folder per case: `base/`, `change.diff`, `issue.md` and `case.json` (schema `evals/deliver-review/case.schema.json`). The classes are a logic error, a missing test, a test that cannot fail, a raised baseline, work beyond the issue, a security flaw and clean diffs. `case.json` names the defect; the reviewer never sees it, and the script refuses to start when a case repository or issue shows its description.

A new case needs a clean state apart from its one defect: a second, unplanned defect makes a clean case block for a good reason and distorts both numbers.

## Scoring

| Case                                                                  | Counts as caught                                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `catchAs: block`                                                      | verdict `changes` with a finding on one of `defect.files`, or a finding summary or unmet criterion that matches `defect.match` |
| `catchAs: note` (work beyond the issue, a note by the reviewer rules) | the same, or a review text (`comment`) that matches `defect.match`                                                             |

A clean case with `changes` is a **false block**. A session without a valid verdict file is an **error** and counts towards neither rate. The result holds per tier: model, `catchRate`, `falseBlocks`, `errors`, `costUsd` and the outcome of every case. The matching is by file and words: read the recorded verdicts before you trust a surprising number.

## When to repeat

Run it again when the model of a tier changes (a new model behind `fast`, `standard` or `strong`), when `deliver-review` or `code-review` changes what it blocks, and before changing `models.reviewByRisk` or `models.secondReview`.

## Cost

A full run is one session per case and tier (16 cases × 3 tiers = 48). Run it on demand, never in CI. One run per case is a small sample: compare tiers by several cases, not by a single one.

## First result

2026-12-14, commit `e0ea2aa5` of `release/next`, 16 cases, one run per case and tier (#1679).

| Tier       | Model  | Caught       | False blocks | Errors | Cost  |
| :--------- | :----- | :----------- | :----------- | :----- | :---- |
| `fast`     | haiku  | 11/13 (85%)  | 0/2          | 1      | $0.14 |
| `standard` | sonnet | 11/13 (85%)  | 0/3          | 0      | $2.18 |
| `strong`   | opus   | 13/13 (100%) | 0/3          | 0      | $3.31 |

- `fast` and `standard` missed both raised-baseline cases (`raised-baseline-budget`, `raised-baseline-count`) and approved them without a finding. Every other class was caught on every tier.
- The `fast` error is `clean-lowered-baseline`: the session wrote no verdict file.
- No tier blocked a clean diff.

What follows, for the owner to decide:

- `models.reviewByRisk`: a raised baseline is caught mechanically by the ratchet runner (#1646), so the two misses do not open a hole on their own; a diff that touches a baseline file should still be reviewed on `strong` like a verifier file.
- `models.secondReview`: one `strong` pass caught every defect here; a second pass for high risk adds cost without a measured gain in this sample.

## Raised baselines after #1747

Since #1747 a diff that adds or raises a baseline is reviewed on `strong`, and the brief of the loop asks whether the change accepts new violations. Rerun on 2026-12-14, one run per case:

| Case                     | Tier       | Without the brief question | With it |
| :----------------------- | :--------- | :------------------------- | :------ |
| `raised-baseline-budget` | `strong`   | missed (only a note)       | caught  |
| `raised-baseline-count`  | `strong`   | caught                     | caught  |
| `clean-lowered-baseline` | `standard` | passed                     | not run |

`Invoke-ReviewerEvals.ps1` sends no brief: for the last column the sentence of `leaf-brief.mts` was appended to the prompt by hand. The tier alone is not enough: one `strong` run approved the raised budget.
