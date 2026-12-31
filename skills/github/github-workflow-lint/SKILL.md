---
name: github-workflow-lint
description: 'Lint .github/workflows/ locally with actionlint and zizmor: broken expressions, wrong inputs, security issues. Use for "lint the workflows", "check GitHub Actions", before pushing a change.'
---

Runs `actionlint` and `zizmor` (offline) on `.github/workflows/` so a workflow error fails locally before CI minutes are spent.

## Run

```powershell
pwsh scripts/Invoke-WorkflowLint.ps1 [-Path <repo root>]
```

## Policy

Copy `templates/zizmor.yml` to `.github/zizmor.yml`; without a repository file the script uses the template as is.

## Gate wiring

In a repository with workflows add a fast check to `.agents/config.json`, run by the gate before the tests:

```json
{
  "checks": [
    {
      "name": "workflow-lint",
      "command": "pwsh <skill-dir>/scripts/Invoke-WorkflowLint.ps1",
      "fast": true
    }
  ]
}
```

Only repositories with workflows need it.

## CI job

`templates/workflow-lint.yml` (copy to `.github/workflows/workflow-lint.yml`) runs the script on every pull request that touches workflows, for repositories that do not get the job from GravionLabs/ci. Adjust the script path to where the skill is committed.

## A finding

Fix it. Only when it is a false positive or accepted, record it with a reason: inline `# zizmor: ignore[<rule>] <reason>` (zizmor) or `.github/actionlint.yaml` (actionlint); the reason is required.
