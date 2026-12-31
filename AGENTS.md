# GravionLabs skills — Working in this repository

GravionLabs/skills is a collection of **skills** (agentskills.io `SKILL.md` format) installed with `npx skills`. Skills load unchanged on Claude Code, OpenCode and GitHub Copilot. Workflows are skills.

## Checks

- Before a commit, run the tests of what you changed and format and lint of the changed files. Leave the gate `pnpm check:changed` and the full suite to the checks of the pull request.
- Never commit with `--no-verify`.

## Documentation

- Public documentation is a page in `site/`, written as `site/README.md` says; `docs/` is internal and not published.
