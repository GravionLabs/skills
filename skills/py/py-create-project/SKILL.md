---
name: py-create-project
description: 'Scaffold a new Python 3.14 project using uv with src layout, ruff, pytest, asyncio support, and a GitHub Actions CI workflow. Use when asked to create or scaffold a new Python project.'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Scaffold a Python project with a production-ready baseline using `uv`. Paths to `scripts/` and `templates/` are relative to this skill's directory.

## Steps

1. **Ask first:** project name; project type **library** (publishable package), **app** (application), or **workspace** (uv monorepo with `libs/` + `apps/`)
2. **Run the scaffold script:**

   ```powershell
   pwsh scripts/New-PythonProject.ps1 -ProjectName <Name> -ProjectType <library|app|workspace>
   ```

   `-Upgrade` resolves the latest compatible versions.

3. **CI:** copy `templates/.github/workflows/ci.yml` into the project. If it publishes, confirm the `PYPI_TOKEN` secret is configured.

4. **Verify:**

   ```powershell
   uv run ruff check .   # no lint errors
   uv run pytest         # tests pass
   uv build              # package builds (library/app)
   ```

5. **Next steps:** add dependencies with `uv add <package>`; uv flags: `py-implementation`

## Constraints

- Dev dependencies in `[dependency-groups] dev` (uv), not `optional-dependencies`; commit `uv.lock`
- Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`), never `@main` or a commit SHA

Report: summary, files created, verify commands.
