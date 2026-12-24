# Skill groups

A group is a plugin in `.claude-plugin/marketplace.json` of GravionLabs/skills; `scripts/groups.json` is its copy. Install form: `npx skills add GravionLabs/skills --skill <name> ... [-g]`. `skills-manage` builds that call from the groups, skips skills already present and adds the external dependencies pinned to a commit. The vault groups are external, see [Vault groups](#vault-groups).

| Group        | Brings                                                                                                         | Install         |
| :----------- | :------------------------------------------------------------------------------------------------------------- | :-------------- |
| `shared`     | `implementation`, `detect-techstack`, `diagnose`, `code-review`, `check-prerequisites`, `project-setup`        | project or `-g` |
| `github`     | `github-issue`, `github-pull-request`, `github-release`, `github-milestone`, `github-project`, `prepare-issue` | project or `-g` |
| `delivery`   | `deliver`, `planner`, `grill-me`, `retro`, `skills-manage`; uses `github` and `shared`                         | project or `-g` |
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

## Vault groups

`vault`, `school` and `teacher` are external: their skills live in GravionLabs/nixe. For them `skills-manage` installs only `vault-setup` (`npx skills add GravionLabs/nixe --skill vault-setup`) and points to `/vault-setup <profile>` (`para`, `school`, `teacher`), which installs the skills of the profile. The list of a profile is data of Nixe, so this repository keeps no second copy (a `-Global` install gets `vault-setup` user-wide; the profile skills are installed into the vault).

The source is not pinned to a commit and `-Ref` does not apply: a vault follows the released Nixe (`npx skills update`). An installed `vault-setup` is kept only when `skills-lock.json` (`-Global`: the global lock file of the skills CLI) records GravionLabs/nixe as its source; else it is installed again from there, and its `/vault-setup update` then moves vault skills installed from GravionLabs/skills.

## Presets

- `core`: `shared`, `github`, `delivery`, `statusline`, no stack skills. Use `core -g` once per machine and the stack group per project.
- `all`: every group of GravionLabs/skills except `skill-tooling`. For machines that mix stacks.
- `skill-tooling` (skill authoring and audit) is for contributors of GravionLabs/skills and never part of `all`; install it by name with `npx skills add GravionLabs/skills --skill skill-write ...`.

Groups only exist at install time: `npx skills` records single skills in `skills-lock.json` and updates them one by one (`npx skills update`, `npx skills check`).

## Detection mapping

detect-techstack emits `ts`, `js`, `py`, `cs`, `rs`, `go`, `kt`, `swift`: `ts` and `js` map to `ts`, `cs` to `dotnet`, the others to the group of the same name. angular framework: `ng` (next to `ts`). notes vault (`.nixe/` or `.obsidian/` folder in the project root, no build file such as `package.json`, `Cargo.toml`, `go.mod`, `*.csproj`): `vault`, plus `school` when `Profile.md` exists in the root or `.nixe/config.json` has `files.school-profile`, plus `teacher` when `Teacher.md` or `Lehrkraft.md` exists in the root or it has `files.teacher-profile`. tauri framework: informational, no group; a Tauri project reports `rs` and usually `ts`, so both are proposed.
