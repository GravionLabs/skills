# GravionLabs skills — Working in this repository

GravionLabs/skills is a collection of **skills** (agentskills.io `SKILL.md` format) installed with `npx skills`. Skills load unchanged on Claude Code, OpenCode and GitHub Copilot. Workflows are skills.

## Checks

- Before a commit, run the tests of what you changed and format and lint of the changed files. Leave the gate `pnpm check:changed` and the full suite to the checks of the pull request.
- Never commit with `--no-verify`.

## Read before

What a skill does is in its `SKILL.md`; the table in README.md lists them. These files hold what binds several skills:

- Before changing a skill of the group `delivery`, `shared`, `github` or `ng`, read `docs/agents-md-refs/delivery.md`, `docs/agents-md-refs/shared.md`, `docs/agents-md-refs/github.md` or `docs/agents-md-refs/ng.md`.
- Before adding, changing, renaming or removing a skill or a group, read `docs/agents-md-refs/skill-changes.md`.
- Before changing `deliver-loop`, its models, events or run data, or a `host-<host>` adapter, read `docs/agents-md-refs/delivery-loop.md`.
- Before changing `github-quota` (its `gh` wrapper, log or report), read `docs/agents-md-refs/github-quota.md`.
- Before you act on a finding of a skills.sh audit (Snyk, Socket, Agent Trust Hub), read `docs/agents-md-refs/audit-findings.md`.
- Before adding or changing a test, read `docs/agents-md-refs/tests.md` (layout, 15 s time budget per file).
- Before writing documentation, read `site/README.md` (public pages and internal documents).

## Adding a rule

Do not add a rule to this file yourself: write it under "Suggested AGENTS.md additions" in the pull request, a person decides.
