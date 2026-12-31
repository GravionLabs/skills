---
name: py-implementation
description: 'Python implementation rules extending `implementation`. Use when writing or changing Python code.'
metadata:
  requires: implementation
---

## uv

- `--frozen` locally; `--no-sync` implies `--frozen`, so never combine the two

## Design

Before a new file, type or package, or a change of more than about 50 lines: read `references/design.md`; it adds to the shared `references/design.md` of `implementation`.

## Review rules

- Type annotations on public function parameters and return values
- No mutable default arguments
- Context managers (`with`) for files, connections, locks
- No `eval()`/`exec()` on untrusted input
- `pathlib.Path` over `os.path`
- 🔴 An import cycle that the diff adds, also one an import inside a function hides (an `if TYPE_CHECKING:` import is none)
- 🟡 A module outside a package imports its `_name`s, or `__init__.py` exports what no caller uses
- The rules of `references/design.md` (read it): a break the diff adds is 🟡; 🔴 for work at import time outside the entry point (`if __name__ == "__main__":`)
