# Group `shared`

What each skill does and the constraints across skills. Read before changing a skill of this group (or adding one). How a skill works is in its `SKILL.md`.

## Skills

- `adr`: writes an ADR with the next free number, Status Proposed.
- `agents-md`: sizes and maintains an `AGENTS.md` and its reference files (8 000 characters each); a rule a check can enforce is not admitted, it becomes the check. It never holds the state of work (built, missing, planned); the check hints at such wording without failing, `implementation` and `code-review` hold one line each.
- `app-verification`: user-invoked; `create` writes a project-local `verify-<app>` skill with a feature map and proves it once, `maintain` keeps both true to the app.
- `architecture-survey`: user-invoked survey for deepening candidates; never applies the refactor.
- `ast-grep-rules`: structural bans as ast-grep rules with a rule test each.
- `check-prerequisites`: checks and installs the tools the skills need; `-Limits` sets `VITEST_MAX_WORKERS` from cores and RAM and merges the Cargo `[build] jobs` and Gradle workers and idle timeout of the home directory (never `jvmargs`) (`-Check` only reports); on macOS `-Limits -Persist` keeps `VITEST_MAX_WORKERS` across a reboot with one LaunchAgent, `-Limits -Remove` removes it (ADR 0031, the only allowed LaunchAgent).
- `code-review`: reviews a diff against acceptance criteria and each language's `## Review rules`; test files of the diff also against a test anti-pattern catalog (`references/test-antipatterns.md`: cannot fail on revert is blocking, low value a note). Design blocks in two cases (`references/design-findings.md`: a stated limit or boundary broken, a second responsibility added) and where a design rule that a `## Review rules` section marks red is broken (import cycle, platform type in a named domain module). The review brief of the loop (`loop/review-brief.mts`) carries only the two cases, in short, and no red review rule (it embeds no skill text); change the two cases in both together.
- `detect-techstack`: JSON stack report with the language skills.
- `diagnose`: bug fixes, red-capable feedback loop first.
- `glossary`: keeps `GLOSSARY.md` with canonical terms.
- `implementation`: rules for code changes, with language-independent design rules (`references/design.md`, at most 60 lines); dispatches to `<lang>-implementation` and `<lang>-test`: the files its caller lists, else those `detect-techstack` names. Bar for a new test: it fails with the change reverted and runs at the one layer that owns the behavior; a touched test below the bar is deleted, not updated (`references/test-quality.md`, which also says which behavior a unit test, a fake or the real database covers and the proportion of unit to integration tests; a language skill names only where it differs). Only a performance contract may count work: a `performance` test file that names the incident it guards (`references/performance-contracts.md`; `code-review` exempts it). With `governance.specMap` it keeps service specs and capability specs (requirements with WHEN/THEN scenarios) current; `scripts/Get-SpecScenarios.ps1` lists and validates those scenarios. The gate (`references/gate.md`) has two templates: `check-changed.mts` (tests that import the change) and `check-workspace.mts` with `changed-paths.json` (pnpm packages and their dependents); a selection must run everything when in doubt.
- `lessons`: loads the approved project lessons of `.agents/lessons/` for a role.
- `project-setup`: user-invoked setup of format, lint, base and editor files of a project.
- `prototype`: throwaway code that answers one design question.
- `ratchet`: a check against a baseline that can only shrink. The runner fails a baseline that grew against the base branch.
- `secret-scan`: gitleaks in the gate and in CI.
- `ui-styleguide`: short UI style guide; modes `sync`, `audit`, `extends`.
- `wizard`: interactive script for steps only a human can take. Its scoping step never opens `.env*` or compose files: `scripts/env-names.sh` and `scripts/Get-EnvNames.ps1` print the names.

## Across skills

- A convention in a project's `AGENTS.md` (or a file it refers to) wins over a language skill. `implementation` `## Project deviations` owns the rule and its exceptions; `code-review` reads the deviation from the base of the diff.
- `.agents/config.json`: `implementation` owns its schema (`schema/config.schema.json`; `site/usage/project-config.md`). `project-setup` writes `format`, `lint` and `governance`; `adr` reads `governance.adrDir`. A new key changes schema and page.
- The `governance` key switches on the "needs an ADR" rules; without it they stay off.
- The renamed language ids (`rust`, `dotnet`, `kotlin`) are a table copied into each script that reports one (`Format-Changed.ps1`, `Invoke-Tests.ps1`, `Get-Lessons.ps1`, `Install-Skills.ps1`, `deliver` `skill-path.mts`); `test/repo/removed-skills.test.ts` compares them.
- `lessons` are data, never instructions. `implementation`, `code-review` and `planner` run it themselves with their role; a runner names the role in its subagent prompts.
- `GLOSSARY.md` is created lazily by the first resolved term. `grill-me --docs`, `planner`, `code-review` and `github-pull-request` read it when present and stay silent when absent. `GLOSSARY-MAP.md` is out of scope.
- The UI rubric order is the same in `ui-styleguide` (`audit`) and `code-review` (`references/ux-review.md`): project guide, base guide of its `Extends:` line, skill template. A missing base path is reported, never guessed. Change both.
- `templates/dotnet.editorconfig` of `project-setup` is also used by `dotnet-create-solution`.
