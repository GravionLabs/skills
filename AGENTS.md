# GravionLabs skills — Working in this repository

GravionLabs/skills is a collection of **skills** (agentskills.io `SKILL.md` format) installed with `npx skills`. Skills load unchanged on Claude Code, OpenCode and GitHub Copilot. Workflows are skills. Successor of GravionLabs/apm-hub (archived).

## Repo rules

- Public docs are the pages in `site/` (see `site/README.md`). `docs/` holds internal documents only (`adr/`, `spikes/`, `specs/`: capability specs), not published.
- There is no manifest per group and no version in any file: a release is a git tag.

## Groups and skills

Each group file says what every skill of its group does and its constraints. Before changing `skills/<group>/` (or adding a skill, to learn whether it already exists), read the file of that group: `docs/agents-md-refs/delivery.md`, `docs/agents-md-refs/shared.md`, `docs/agents-md-refs/github.md`, `docs/agents-md-refs/dotnet.md`, `docs/agents-md-refs/ts.md`, `docs/agents-md-refs/py.md`, `docs/agents-md-refs/rust.md`, `docs/agents-md-refs/go.md`, `docs/agents-md-refs/kotlin.md`, `docs/agents-md-refs/swift.md`, `docs/agents-md-refs/ng.md`, `docs/agents-md-refs/skill-tooling.md`, `docs/agents-md-refs/statusline.md`.

- Before changing `deliver-loop`, its models, events or run data, or a `host-<host>` adapter, read `docs/agents-md-refs/delivery-loop.md`.
- Before changing `github-quota` (its `gh` wrapper, log or report), read `docs/agents-md-refs/github-quota.md`.
- Before you act on a finding of a skills.sh audit (Snyk, Socket, Agent Trust Hub), read `docs/agents-md-refs/audit-findings.md`.

Every language group provides `<lang>-implementation` (conventions + `## Review rules`) and `<lang>-test`.

## Skill conventions

- Long material of a `SKILL.md` goes to `references/` (loaded conditionally), templates to `templates/` or `assets/`, repeatable procedures to `scripts/*.ps1`.
- Shell blocks use ` ```powershell `. Scripts are PowerShell 7+ and are invoked as `pwsh scripts/<Name>.ps1`; paths inside a skill are relative to the skill directory.
- Compose, don't duplicate: one skill owns a workflow, others delegate by name.
- Rules live in `skills/skill-tooling/skill-write/references/skill-writing-rules.md`.

## Tests

Before adding or changing a test, read `docs/agents-md-refs/tests.md` (layout, 15 s time budget per file, `PwshWorker`).

## Checks

- Run `pnpm run check:changed` once when the work is done.
- Never skip it and never commit with `--no-verify`.
- Run it in the foreground with a timeout.

## Adding or changing a skill

1. Use the `skill-write` skill (or copy `assets/skill-template-optimized.md`) under `skills/<group>/<name>/`.
2. Update the group `description` in `.claude-plugin/marketplace.json` if the scope changed.
3. Update the file of the group or topic in `docs/agents-md-refs/` and the table in README.md.
4. Commit with a conventional message (`feat(ng): …`, `refactor(skills): …`).

## See also

- [README.md](README.md) — installing skills
- [site/concepts/skill-frontmatter.md](site/concepts/skill-frontmatter.md) — why the frontmatter is restricted
- [CONTRIBUTING.md](CONTRIBUTING.md) — incl. public surface and rename policy
