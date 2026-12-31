# Overview

GravionLabs/skills is a library of reusable **skills** in the [agentskills.io](https://agentskills.io) `SKILL.md` format, installed with [`npx skills`](https://github.com/vercel-labs/skills). One skill source loads unchanged on **Claude Code**, **OpenCode** and **GitHub Copilot**. Workflows are skills. The skill `deliver` chains them from issue to merged PR, see [delivery](delivery.md); the whole path from an Objective to a release is the [delivery model](delivery/model.md).

This documentation is also published as a site at <https://gravionlabs.github.io/skills/>.

## What a group gives you

A group is a set of skills for one domain, listed in `.claude-plugin/marketplace.json`. Installing it copies (or links) the skills into your repository, where the agent picks them up by their `description` or when you name them. `/skills-manage` resolves the groups for a project; `npx skills add GravionLabs/skills --skill <name>` installs single skills.

| Group           | What it covers                                                                                                                                                                                                                                                                                                                                                                 |
| :-------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared`        | `implementation` (tests per change), `detect-techstack`, `code-review` (blocking findings and notes), `diagnose` (bug diagnosis), `check-prerequisites`, `lessons` (approved project lessons per role), `adr` (ADR with the next free number, see [governance](usage/governance.md))                                                                                           |
| `delivery`      | `deliver`, `deliver-review`, `planner`, `grill-me`, `skills-manage`                                                                                                                                                                                                                                                                                                            |
| `github`        | `github-issue` ([Objective] → Epic → Feature → PBI hierarchy with native sub-issues), `github-pull-request`, `github-release`, `github-milestone` (milestones `M<nnn>`, renamed `M<nnn> (x.y.z)` on close: current and all with their progress, create, close after the release tag), `prepare-issue` (writes an issue for a kind of work: docs, bug, risky, research, review) |
| `dotnet`        | `cs-implementation`, `cs-test`, `dotnet-create-solution`, `dotnet-aspire` (AppHost for local orchestration)                                                                                                                                                                                                                                                                    |
| `ts`            | `ts-implementation`, `ts-test`, `ts-create-project`, `ts-pnpm-workflow`, `setup-oxc-husky`                                                                                                                                                                                                                                                                                     |
| `py`            | `py-implementation`, `py-test`, `py-create-project`                                                                                                                                                                                                                                                                                                                            |
| `rs`            | `rs-implementation`, `rs-test`, `rs-build-cache`                                                                                                                                                                                                                                                                                                                               |
| `go`            | `go-implementation`, `go-test`                                                                                                                                                                                                                                                                                                                                                 |
| `kt`            | `kt-implementation`, `kt-test`                                                                                                                                                                                                                                                                                                                                                 |
| `swift`         | `swift-implementation`, `swift-test`                                                                                                                                                                                                                                                                                                                                           |
| `ng`            | `ng-implementation`, `ng-test`, `ng-create-project`, `ng-ag-grid`, `ng-helix`                                                                                                                                                                                                                                                                                                  |
| `statusline`    | `context-statusline`: status line and context warning hook                                                                                                                                                                                                                                                                                                                     |
| `skill-tooling` | `skill-write`, `skill-audit`, `skill-slim` (contributor tooling, not in the `all` preset)                                                                                                                                                                                                                                                                                      |

Presets of `/skills-manage`: `core` (`shared`, `github`, `delivery`, `statusline`, for the global install) and `all` (every group except `skill-tooling`). The full list with descriptions is generated into [skill-list.md](skill-list.md).

The skills for notes vaults (`vault-*`, `school-*`) live in [GravionLabs/nixe](https://github.com/GravionLabs/nixe).

## How the skills fit together

`detect-techstack` names the language skills, `implementation` and `code-review` dispatch to them, and `planner` and `deliver` sit on top; `github-issue` is the entry point for issue work. The diagram is on [skill composition](concepts/composition.md), the issue hierarchy and labels on the [issue model](concepts/issue-model.md).

Skills delegate by name instead of repeating each other. One skill owns a workflow; the others call it.

## Where to go next

- [Quick start](quick-start.md): install the skills and run a first prompt
- [Skills](concepts/skills.md): how skills load on each platform and how they are structured
- [Skill composition](concepts/composition.md) and [issue model](concepts/issue-model.md): how the skills call each other, and the Objective, Epic, Feature, PBI and Bug hierarchy with its labels
- [Skill frontmatter convention](concepts/skill-frontmatter.md): the restricted frontmatter that keeps skills portable
- [Stack setups](guides/stack-setups.md), [work an issue by hand](guides/work-an-issue-by-hand.md) and [fix a bug](guides/fix-a-bug.md): end-to-end examples with the installed skills
- [Lessons](guides/learn-from-runs.md): approved project lessons and which roles read them
- [ADRs and specs](usage/governance.md): how the `governance` key ties `adr`, `planner`, `implementation`, `code-review`, `deliver` and CI together
- [Skill companion directories](usage/skill-companion-dirs.md): `scripts/`, `references/`, `templates/`, `assets/`
- [Plan an issue](guides/plan-an-issue.md), [work an issue by hand](guides/work-an-issue-by-hand.md) and [delivery](delivery.md): one issue per session, and delivery through `/deliver`
- [herdr with the skills](guides/herdr.md): pane tokens, sidebar layout and the herdr plugins for `/deliver`
- [Prerequisites](prerequisites.md): tools the skill scripts depend on
- [LSP configuration](lsp-configuration.md): language servers for Copilot CLI
- [CONTRIBUTING.md](../CONTRIBUTING.md) and [AGENTS.md](../AGENTS.md): adding or changing skills ([the steps](../docs/agents-md-refs/skill-changes.md))

## Guiding principles

- One `SKILL.md` ≤ 100 lines; long material lives in `references/`, procedures in `scripts/`.
- Rules the model does not already know: repo conventions, tool contracts, repeatable procedures. No generic tutorials.
- Compose, don't duplicate.
- The agent proposes, the developer approves.
