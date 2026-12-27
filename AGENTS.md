# GravionLabs skills — Working in this repository

GravionLabs/skills is a collection of **skills** (agentskills.io `SKILL.md` format) installed with `npx skills`. Skills load unchanged on Claude Code, OpenCode and GitHub Copilot. Workflows are skills.

## Checks

- Before a commit, run the tests of what you changed and format and lint of the changed files. Leave the gate `pnpm check:changed` and the full suite to the checks of the pull request.
- Run it here only when the change is about these checks themselves or a person asks for it, once and never two at the same time. Then in the foreground with a timeout.
- When a check of the pull request fails, run that test or step here before you push the fix.
- Never commit with `--no-verify`.

## Read before

Before changing `skills/<group>/` (or adding a skill, to learn whether it already exists), read the file of that group: `docs/agents-md-refs/delivery.md`, `docs/agents-md-refs/shared.md`, `docs/agents-md-refs/github.md`, `docs/agents-md-refs/dotnet.md`, `docs/agents-md-refs/ts.md`, `docs/agents-md-refs/py.md`, `docs/agents-md-refs/rs.md`, `docs/agents-md-refs/go.md`, `docs/agents-md-refs/kt.md`, `docs/agents-md-refs/swift.md`, `docs/agents-md-refs/ng.md`, `docs/agents-md-refs/skill-tooling.md`, `docs/agents-md-refs/statusline.md`.

- Before adding, changing, renaming or removing a skill or a group, read `docs/agents-md-refs/skill-changes.md`.
- Before changing `deliver-loop`, its models, events or run data, or a `host-<host>` adapter, read `docs/agents-md-refs/delivery-loop.md`.
- Before changing `github-quota` (its `gh` wrapper, log or report), read `docs/agents-md-refs/github-quota.md`.
- Before you act on a finding of a skills.sh audit (Snyk, Socket, Agent Trust Hub), read `docs/agents-md-refs/audit-findings.md`.
- Before adding or changing a test, read `docs/agents-md-refs/tests.md` (layout, 15 s time budget per file).
- Before writing documentation, read `site/README.md` (public pages and internal documents).

## Adding a rule

Do not add a rule to this file yourself: write it under "Suggested AGENTS.md additions" in the pull request, a person decides.
