---
name: app-verification
description: 'Generate a project-local skill verify-<app> that tells an agent how to launch the app, check its health, drive it like a user, capture evidence and clean up, with a feature map, and run it once before handing it over. Use for "/app-verification create", "create a verify skill for this app".'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Writes `.agents/skills/verify-<app>/` into the current repository, so that any agent can prove a change in the running app. Adapted from `create-verification-skill` of ahmedbenaw/pstack (MIT). Paths below are relative to this skill's directory; the generated skill's paths are relative to the repository root.

Input: `/app-verification create [<app or directory>]`.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Any other mode does not exist yet: say so and stop.

## Mode `create`

Read `references/create.md` before step 1: the interview, the proof run and the rules.

1. Interview the repository, not the user. Ask only what the code cannot answer.
2. A `verify-<app>` skill already exists: report it and stop, unless the user asked to replace it.
3. Write the skill from `templates/verify-app/SKILL.md`, the map from `templates/verify-app/features/README.md` and one file per user-facing feature (3–5 to start) from `templates/verify-app/features/feature.md`. Replace every `<…>` placeholder; delete the template comments.
4. Link `.claude/skills/verify-<app>` to it.
5. Check the structure and fix every gap until it exits 0:

   ```powershell
   pwsh scripts/Test-VerifySkill.ps1 -Path <repository>/.agents/skills/verify-<app>
   ```

6. Proof run, only after step 5 passed: launch, doctor, one mapped feature, evidence capture, cleanup; then confirm the evidence still exists.
7. Report: the skill path, the mapped features, the evidence files, and `proven` or `draft` (with the step that did not run and why). A skill whose proof run did not complete is a draft. Commit only when asked; the pull request touches agent configuration, so a person merges it.
