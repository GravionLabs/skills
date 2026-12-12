# Reviewer cases

One folder per case: `base/` (the repository before the change), `change.diff` (the change under review), `issue.md` (the issue text) and `case.json` (schema: `case.schema.json`), which names the class and the one defect. The reviewer sees the repository built from `base/` and `change.diff`, and `issue.md`; never `case.json`. Run with `pwsh scripts/Invoke-ReviewerEvals.ps1`, see site/usage/reviewer-evals.md.
