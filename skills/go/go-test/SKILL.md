---
name: go-test
description: >
  Go test rules using go test (testify, t.Parallel, race detector, database
  and integration tests). Use when writing or running tests in a Go project.
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: standard `testing` package; `testify` (`assert`/`require`) optional, only if already in `go.mod`
- **Targeted run** (per commit): `go test ./path/to/pkg -run '^TestName$'` for the packages of the changed code; unknown mapping: `go test -short ./...`
- **Race detector**: `go test -race ./...` (before the pull request and in CI)

## Writing Tests

Code around a database, also in a project whose tests all open it:

- **The decision: a table test, most tests.** The rule is a function that takes values (the current time too) and returns values or an error, `orders.Order{Total: 101}.Approve(100)`; a rule inside a handler or a store moves out first. No fake, no database.
- **The flow: a hand-written fake, few tests.** `type fakeOrders map[string]orders.Order` implements the interface the flow declares; the test asserts what is saved.
- **The access: the real database**, only in the package that owns the SQL: the query, the lock, the rollback, none of the cases of the rule.

General:

- Integration tests (DB, HTTP, containers) do not run by default; follow the way the project has:
  - a build tag: first line `//go:build integration`, run with `go test -tags=integration ./...`
  - an environment variable: `t.Skip` with the name of the variable when it is not set. CI sets it, else the tests are skipped there without anyone noticing
- A boundary is replaced with a hand-written fake by default, as Go interfaces are small; a mock library only if already in `go.mod`
- A test that a failed change rolls back also writes the row again under a deadline: a transaction left open still holds the lock

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A lone `assert.NotNil(t, got)`, or an `err != nil` check without `errors.Is`/`errors.As` as the only assertion
- 🟡 `t.Run` table rows that do not differ in behavior
- 🟡 A test that simulates a missing tool sets `PATH` to a directory that holds only the tools the test needs (`t.Setenv("PATH", dir)` with `dir` from `t.TempDir()`), never system paths such as `/usr/bin:/bin`: the tool may exist on the CI image and the test turns red there
