---
name: py-implementation
description: 'Python implementation and test rules (pytest) extending `implementation`. Use when writing or changing Python code.'
metadata:
  requires: implementation
---

## Framework

- **Format/Lint**: ruff — see `## Format`
- **Type checker**: mypy (optional, in `pyproject.toml`)
- **uv flags** (`--frozen` / `--locked` / `--no-sync`, dependency groups, CI env vars): read `references/uv-cli.md` (relative to this skill's directory)

## Format

- Extensions: `.py .pyi`
- Format: `uv run ruff format {files}` then `uv run ruff check --fix {files}`
- Check (read-only): `uv run ruff format --check {files}` and `uv run ruff check {files}`
- Run after green tests, before the commit: `pwsh <implementation dir>/scripts/Format-Changed.ps1 -Language py` (`-Check` for the check commands; not-configured, override: references/format.md of `implementation`); `<implementation dir>` is the folder of the shared skill `implementation`, not of this skill: `../implementation` from this skill's folder, `../../shared/implementation` in a checkout of the skills repository

## Imports

- Standard library first, then third-party, then local
- Avoid `from module import *`
- Type imports: `from collections.abc import Sequence`

## Conventions

- Naming: `snake_case` for functions/variables, `PascalCase` for classes
- Types: always annotate public function signatures
- Async: `async def` + `await`, use `asyncio` or `anyio`
- File naming: `snake_case.py`

## Tests

Load `py-test` for runner config, marks, naming, mocking and coverage.

## Gate

Run `just check-changed` once when the work is done (the gate of this stack; `implementation` runs it through `Invoke-Gate.ps1`): `../../shared/implementation/references/gate.md`.

## Review rules

- 🔴 Lint run (`Format-Changed.ps1 -Lint -Language py` of the shared skill `implementation`, see `## Format`; ruff) exits non-zero: error-level findings; 🟡 warning-level findings
- Type annotations on public function parameters and return values
- No mutable default arguments; no bare `except:`
- Context managers (`with`) for files, connections, locks
- No `eval()`/`exec()` on untrusted input; parameterized SQL; no hardcoded secrets
- `pathlib.Path` over `os.path`; `dataclass`/`NamedTuple` for structured data
- Tests follow `py-test`
