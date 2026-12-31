---
name: skill-slim
description: 'Measure skills across a package or repo, classify content as keep, move, delete or dedupe, then apply approved changes. Use to slim or trim skills or cut token cost.'
metadata:
  requires: skill-write
---

Measure the skills of a package or repository, classify their content and apply the changes the user approves.

## Prerequisites

- Repo root; run read-only analysis first — **no edits before the user approves the findings**
- Follow `../skill-write/references/skill-writing-rules.md` for the target shape

Paths to `scripts/` are relative to this skill's directory.

## Instructions

### 1. Measure

```powershell
pwsh scripts/Get-SkillReport.ps1 -Root .
```

It prints JSON on stdout.

### 2. Classify

Read each large skill and its references and give every block one bucket by the rules: keep, delete, move or deduplicate. The test for delete: **could the model write this itself?** A repo-specific rule in a deleted block is folded into the matching `<lang>-implementation`.

Also flag: contradictions between skills (tools, folders, naming), links that leave the package.

### 3. Report and wait

Show a findings table (skill, bucket, what, estimated bytes saved), the decisions needed from the user, and a phased plan (deletions → merges → splits → consistency fixes). **Stop for approval.**

### 4. Apply

One commit per phase. After each: `node scripts/check-marketplace.mjs --fix` (repo root), the report again with `-FailOnDangling -FailOnOverLimit`, and the tests of the changed skills.

## Gotchas

- Deleting a skill leaves references in `AGENTS.md`, `README.md` and the docs: grep for the name
- Keep a trimmed skill's `description` triggering on the same requests
- Never trim vendored content you cannot verify; condense to the non-obvious facts only
