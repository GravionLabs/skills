---
name: py-test
description: >
  Python test rules using pytest with pytest-asyncio (runner config, marks, mocking,
  coverage). Use when writing or running tests in a Python project.
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: pytest + pytest-asyncio; a project without `asyncio_mode = "auto"` needs `@pytest.mark.asyncio` on each `async def test_*`
- **Targeted run** (per commit): `uv run pytest <path>` (plain `pytest <path>` without uv) for the test files of the changed code; unknown mapping: `uv run pytest -m unit`

## Writing Tests

- Unit (no I/O) in `tests/unit/`, integration (DB/HTTP) in `tests/integration/`, both mirroring the `src/` layout; name `test_<condition>_<expected>`
- Exactly one type mark per test function: `@pytest.mark.unit`, `.integration` or `.manual`
- The markers are registered by the `py-create-project` template (`--strict-markers`, `manual` skipped by default, run with `-m manual`)

## Gotchas

- A boundary is replaced with `create_autospec` (`mocker.create_autospec` of `pytest-mock`) or a hand-written fake. `monkeypatch` only for env vars and attributes
- HTTP (httpx) is replaced with `respx`; the time is a parameter, `freezegun` only where it cannot be
- `# pragma: no cover` only for platform-specific branches, with a comment

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 `pytest.raises(Exception)` instead of the specific exception
