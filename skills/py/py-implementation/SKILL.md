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

## Design

Before a new file, type or package, or a change of more than about 50 lines: read `references/design.md` (relative to this skill's directory); it adds to the shared `references/design.md` of `implementation`.

## Review rules

- Type annotations on public function parameters and return values
- No mutable default arguments; no bare `except:`
- Context managers (`with`) for files, connections, locks
- No `eval()`/`exec()` on untrusted input
- `pathlib.Path` over `os.path`; `dataclass`/`NamedTuple` for structured data
- 🔴 Work at import time that the diff adds: I/O, a connection, an environment read or a thread at module level (not in the entry point, `if __name__ == "__main__":`)
- 🔴 An import cycle that the diff adds, also one an import inside a function hides (an `if TYPE_CHECKING:` import is none)
- 🟡 A module outside a package imports its `_name`s, or `__init__.py` exports what no caller uses
- 🟡 A base class that only declares methods where a `Protocol` fits, or a `Protocol` with no second implementation and no seam
- 🟡 I/O inside the logic that decides
- 🟡 A `dict` passed through layers where a `dataclass` (Pydantic at the edge) fits
- Tests follow `py-test`
