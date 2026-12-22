---
name: py-implementation
description: 'Python implementation and test rules (pytest) extending `implementation`. Use when writing or changing Python code.'
metadata:
  requires: implementation
---

## Framework

- **Format/Lint**: ruff
- **Type checker**: mypy (optional, in `pyproject.toml`)
- **uv flags**: `--locked` in CI (fails when `uv.lock` would change), `--frozen` locally; `--no-sync` implies `--frozen`, so never combine the two

## Review rules

- Type annotations on public function parameters and return values
- No mutable default arguments; no bare `except:`
- Context managers (`with`) for files, connections, locks
- No `eval()`/`exec()` on untrusted input
- `pathlib.Path` over `os.path`; `dataclass`/`NamedTuple` for structured data
- Tests follow `py-test`
