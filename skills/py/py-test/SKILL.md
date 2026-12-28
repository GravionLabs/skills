---
name: py-test
description: >
  Python test rules using pytest with pytest-asyncio (runner config, marks, mocking,
  coverage). Use when writing or running tests in a Python project.
---

## Prerequisites

- the project's Python (`.python-version` or `requires-python`), uv installed (`uv sync` before running tests)

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: pytest + pytest-asyncio (`asyncio_mode = "auto"`)
- **Targeted run** (per commit): `uv run pytest <path>` (plain `pytest <path>` without uv) for the test files of the changed code; unknown mapping: `uv run pytest -m unit`
- uv flags for CI vs. local runs: `py-implementation`

## Writing Tests

- Unit (no I/O) in `tests/unit/`, integration (DB/HTTP) in `tests/integration/`, both mirroring the `src/` layout; name `test_<condition>_<expected>`
- The rule: unit tests of a function that takes values (the current time too), most tests. The flow: few unit tests with the replaced boundary. The access: the real database, clearly fewer tests, none of the cases of the rule
- Exactly one type mark per test function: `@pytest.mark.unit`, `.integration` or `.manual`
- The markers are registered by the `py-create-project` template (`--strict-markers`, `manual` skipped by default); in another project register them under `[tool.pytest.ini_options] markers` before use

## Gotchas

- `asyncio_mode = "auto"` is set by `py-create-project`, so `async def test_*` needs no marker; add `@pytest.mark.asyncio` only in projects without auto mode
- A boundary is replaced with `create_autospec` (`mocker.create_autospec` of `pytest-mock`) or a hand-written fake, both equal; which when: `implementation` `references/test-quality.md`. `monkeypatch` only for env vars and attributes
- HTTP (httpx) is replaced with `respx`; the time is a parameter, `freezegun` only where it cannot be
- `# pragma: no cover` only for platform-specific branches, with a comment

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A bare `assert result` as the only assertion
- 🔴 `pytest.raises(Exception)` instead of the specific exception
- 🔴 Only `mock.assert_called_with(…)` on a mock, unless the call is the result (a sent message)
- 🟡 `@pytest.mark.parametrize` rows that do not differ in behavior
