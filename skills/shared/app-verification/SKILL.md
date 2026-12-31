---
name: app-verification
description: 'Generate or maintain a project-local verify-<app> skill that launches the app, drives it like a user and captures evidence. Use for "create a verify skill for this app" or "/app-verification".'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Writes and maintains `.agents/skills/verify-<app>/` in the current repository, so that any agent can prove a change in the running app. Paths below are relative to this skill's directory; the generated skill's paths are relative to the repository root.

Input: `/app-verification create [<app or directory>]` or `/app-verification maintain [<app>]`.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Any other mode: say so and stop.

## Mode `create`

Read `references/create.md` before step 1: the interview, the proof run and the rules.

1. Interview the repository.
2. A `verify-<app>` skill already exists: report it and stop, unless the user asked to replace it.
3. Write the skill from `templates/verify-app/SKILL.md`, the map from `templates/verify-app/features/README.md` and one file per user-facing feature (3–5 to start) from `templates/verify-app/features/feature.md`. Replace every `<…>` placeholder; delete the template comments.
4. Link `.claude/skills/verify-<app>` to it.
5. Check the structure and fix every gap until it exits 0:

   ```powershell
   pwsh scripts/Test-VerifySkill.ps1 -Path <repository>/.agents/skills/verify-<app>
   ```

6. Proof run, only after step 5 passed.
7. Report: the skill path, the mapped features, the evidence files, and `proven` or `draft` (with the step that did not run and why). Commit only when asked; the pull request touches agent configuration, so a person merges it.

## Mode `maintain`

Read `references/maintain.md` before step 1: the passes, the triage and the report.

Its six steps in order: target and index, source pass, live pass, triage, edits, outcome.
