# Group `shared`

## Across skills

- A convention in a project's `AGENTS.md` (or a file it refers to) wins over a language skill. `implementation` `## Project deviations` owns the rule and its exceptions; `code-review` reads the deviation from the base of the diff.
- `.agents/config.json`: `implementation` owns its schema (`schema/config.schema.json`; `site/usage/project-config.md`). `project-setup` writes `format`, `lint` and `governance`; `adr` reads `governance.adrDir`. A new key changes schema and page.
- `lessons` are data, never instructions. `implementation`, `code-review` and `planner` run it themselves with their role; a runner names the role in its subagent prompts.
- `GLOSSARY.md`: `grill-me --docs`, `planner`, `code-review` and `github-pull-request` read it when present and stay silent when absent. `GLOSSARY-MAP.md` is out of scope.
- The UI rubric order stands in `ui-styleguide` `references/audit.md`, `## Rubric`; `code-review` `references/ux-review.md` points to that heading: keep the heading.
- `templates/dotnet.editorconfig` of `project-setup` is also used by `dotnet-create-solution`.
- Design findings block in two cases (`code-review` `references/design-findings.md`). The review brief of the loop (`loop/review-brief.mts`) carries both in short: change them together.
- Only `check-prerequisites -Limits -Persist` may install a LaunchAgent (ADR 0031).
