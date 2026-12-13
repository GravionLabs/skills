---
name: go-implementation
description: 'Go implementation rules (gofmt, go vet, golangci-lint) extending `implementation`. Use when writing or changing Go code.'
metadata:
  requires: implementation
---

## Framework

- **Build**: `go build ./...`
- **Static checks**: `go vet ./...` is mandatory; `golangci-lint run` when the project has a `.golangci.y*ml`
- **Module**: `go.mod` at the module root; `go mod tidy` after changing imports

## Format

Run after green tests, before the commit: `pwsh <implementation dir>/scripts/Format-Changed.ps1 -Language go` (`-Check` for the check commands; not-configured, override: references/format.md of `implementation`); `<implementation dir>` is the folder of the shared skill `implementation`, not of this skill: `../implementation` from this skill's folder, `../../shared/implementation` in a checkout of the skills repository

## Tests

Load `go-test` for table-driven tests, testify, parallelism, race detector and build tags.

## Gate

`just check-changed`, once when done: `../../shared/implementation/references/gate.md`.

## Review rules

- 🔴 Lint run (`Format-Changed.ps1 -Lint -Language go` of the shared skill `implementation`, see `## Format`; golangci-lint) exits non-zero: error-level findings; 🟡 warning-level findings
- 🔴 Ignored error (`_ = f()` or unchecked return) on fallible calls; `panic` for expected failures
- 🔴 Data race: shared state written from goroutines without a mutex, channel or atomic
- 🔴 Hardcoded secrets; SQL built by string formatting
- 🟡 Error returned without context, wrapped with `%v` instead of `%w`, or compared with `==`/string matching instead of `errors.Is`/`errors.As`, or both logged and returned
- 🟡 Missing `ctx` on I/O functions, `context.Background()` inside request paths, `context` stored in a struct, missing `defer cancel()`
- 🟡 Goroutine without a stop condition; `defer` inside a loop that holds resources
- 🟡 `gofmt`, `go vet` or `golangci-lint` not clean; `//nolint` without a justifying comment
- 🟢 `util`/`common` packages, code that other modules must not import outside `internal/`, interfaces declared on the producer side, `init()` side effects or mutable package state
- 🟢 Tests follow `go-test`
