# Directory structure and marks

## Directory

```
tests/
├── conftest.py
├── unit/
│   ├── conftest.py
│   └── test_<module>.py
├── integration/
│   ├── conftest.py
│   └── test_<module>.py
└── manual/
    └── test_<module>.py
```

Mirror the `src/` layout.

## Marks

The `unit`, `integration` and `manual` markers are registered in `pyproject.toml` by the `py-create-project` template (`--strict-markers`, `manual` skipped by default). In a project that was not scaffolded with it, register them under `[tool.pytest.ini_options] markers` before use.
