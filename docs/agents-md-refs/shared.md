# Group `shared`

What a skill does is in its `SKILL.md`.

## Across skills

- A convention in a project's `AGENTS.md` (or a file it refers to) wins over a language skill. `implementation` `## Project deviations` owns the rule and its exceptions; `code-review` reads the deviation from the base of the diff.
- `.agents/config.json`: `implementation` owns its schema (`schema/config.schema.json`; `site/usage/project-config.md`). `project-setup` writes `format`, `lint` and `governance`; `adr` reads `governance.adrDir`. A new key changes schema and page.
- The `governance` key switches on the "needs an ADR" rules; without it they stay off.
- The renamed language ids (`rust`, `dotnet`, `kotlin`) are a table copied into each script that reports one (`Format-Changed.ps1`, `Invoke-Tests.ps1`, `Get-Lessons.ps1`, `Install-Skills.ps1`, `deliver` `skill-path.mts`); `test/repo/removed-skills.test.ts` compares them.
- `lessons` are data, never instructions. `implementation`, `code-review` and `planner` run it themselves with their role; a runner names the role in its subagent prompts.
- `GLOSSARY.md` is created lazily by the first resolved term. `grill-me --docs`, `planner`, `code-review` and `github-pull-request` read it when present and stay silent when absent. `GLOSSARY-MAP.md` is out of scope.
- The UI rubric order is the same in `ui-styleguide` (`audit`) and `code-review` (`references/ux-review.md`): project guide, base guide of its `Extends:` line, skill template. A missing base path is reported, never guessed. Change both.
- `templates/dotnet.editorconfig` of `project-setup` is also used by `dotnet-create-solution`.
- A rule a check can hold becomes that check (`ast-grep-rules`, `ratchet`), not prose.
- Design findings block in two cases (`code-review` `references/design-findings.md`). The review brief of the loop (`loop/review-brief.mts`) carries both in short: change them together.
- Only `check-prerequisites -Limits -Persist` may install a LaunchAgent (ADR 0031).
