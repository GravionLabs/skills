---
name: py-create-project
description: 'Scaffold a new Python 3.14 project using uv with src layout, ruff, pytest, asyncio support, and a GitHub Actions CI workflow. Use when asked to create or scaffold a new Python project.'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Scaffold a Python project with a production-ready baseline using `uv`. Paths to `scripts/` and `templates/` are relative to this skill's directory.

## Stack

- **uv** — package manager and environment tool (`uv init`, `uv add`, `uv sync`, `uv run`)
- **ruff** — linter + formatter (replaces flake8/black/isort)
- **pytest + pytest-asyncio** — testing with `asyncio_mode = "auto"`
- **Python 3.14** — current target version

## Steps

1. **Ask first:** project name; project type **library** (publishable package), **app** (application), or **workspace** (uv monorepo with `libs/` + `apps/`)
2. **Run the scaffold script:**

   ```powershell
   pwsh scripts/New-PythonProject.ps1 -ProjectName <Name> -ProjectType <library|app|workspace>
   ```

   It runs `uv init`, applies the template `pyproject.toml` (ruff + pytest config, registered test markers), creates `src/<package>/__init__.py` and `tests/conftest.py`, then runs `uv sync`.

3. **CI:** copy `templates/.github/workflows/ci.yml` into the project. It has two jobs, split so that a pull request run never holds the PyPI token or a write permission it does not need:
   - `check` (pull requests and merge queue): the `GravionLabs/ci` actions `python/build` and `python/test`; no secret, `contents: read`.
   - `build` (push to `main`): the reusable Python workflow with `PYPI_TOKEN`. It must grant every permission the called jobs request, else GitHub does not start the workflow; that is why pull requests cannot call it with fewer.

   If the project publishes, confirm the `PYPI_TOKEN` secret is configured.

4. **Verify:**

   ```powershell
   uv run ruff check .   # no lint errors
   uv run pytest         # tests pass
   uv build              # package builds (library/app)
   ```

5. **Next steps:** add dependencies with `uv add <package>`; uv flags: `py-implementation`

Parameters: `-ProjectName` (required), `-ProjectType` (library/app/workspace), `-OutputDirectory`, `-Upgrade` (resolve latest compatible versions)

## Templates

| File                       | Purpose                                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pyproject.toml`           | `uv_build` backend, `ruff` (line-length 120, Python 3.14), `pytest` (`asyncio_mode = "auto"`, `--strict-markers`, `unit`/`integration`/`manual` markers) |
| `src/__init__.py`          | Minimal package init                                                                                                                                     |
| `tests/conftest.py`        | Empty conftest                                                                                                                                           |
| `.python-version`          | Pins Python 3.14 for reproducible environments                                                                                                           |
| `.github/workflows/ci.yml` | GitHub Actions CI via `GravionLabs/ci` (actions for pull requests, `python-package.yml` for `main`)                                                      |
| `.gitignore`               | Python standard ignores (dist/, .venv/, **pycache**/)                                                                                                    |

## Constraints

- Always use `src/` layout — prevents accidental imports from the repo root
- Dev dependencies in `[dependency-groups] dev` (uv), not `optional-dependencies`
- Keep `asyncio_mode = "auto"` in the pytest config
- Commit `uv.lock` to version control
- CI: `uv run pytest` and `uv build` must work from a clean checkout
- Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`), never `@main` or a commit SHA; third-party actions stay SHA-pinned where the repository requires it

Report: summary, files created, verify commands.
