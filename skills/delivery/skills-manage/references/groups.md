# Skill groups

A group is a plugin in `.claude-plugin/marketplace.json` of GravionLabs/skills; `scripts/groups.json` is its copy. Install form: `npx skills add GravionLabs/skills --skill <name> ... [-g]`. `skills-manage` builds that call from the groups, skips skills already present and adds the external dependencies pinned to a commit. The vault groups are external.

| Group        | Brings                                                                                                         | Install         |
| :----------- | :------------------------------------------------------------------------------------------------------------- | :-------------- |
| `shared`     | `implementation`, `detect-techstack`, `diagnose`, `code-review`, `check-prerequisites`, `project-setup`        | project or `-g` |
| `github`     | `github-issue`, `github-pull-request`, `github-release`, `github-milestone`, `github-project`, `prepare-issue` | project or `-g` |
| `delivery`   | `deliver`, `planner`, `grill-me`, `skills-manage`; uses `github` and `shared`                                  | project or `-g` |
| `statusline` | `context-statusline` (status line and context warning hook)                                                    | `-g`            |
| `ts`, `py`   | `<lang>-implementation`, `<lang>-test`, project scaffolding                                                    | per project     |
| `rs`         | `rs-implementation`, `rs-test`, `rs-build-cache`                                                               | per project     |
| `go`         | `go-implementation`, `go-test`                                                                                 | per project     |
| `kt`         | `kt-implementation`, `kt-test`                                                                                 | per project     |
| `swift`      | `swift-implementation`, `swift-test`                                                                           | per project     |
| `ng`         | Angular skills, plus `angular/skills` (`angular-developer`)                                                    | per project     |
| `vault`      | external: notes vault skills of GravionLabs/nixe (`vault-inbox`, ...), through `vault-setup`                   | per vault       |
| `school`     | external: school vault skills of GravionLabs/nixe (`school-summary`, `school-exam`, ...)                       | per vault       |
| `teacher`    | external: teacher vault skills of GravionLabs/nixe (`teach-unit`, `teach-lesson`, ...)                         | per vault       |
| `dotnet`     | .NET skills, plus `dotnet/skills` (`csharp-scripts`, `dotnet-pinvoke`, `nuget-trusted-publishing`)             | per project     |
