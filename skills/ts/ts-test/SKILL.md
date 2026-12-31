---
name: ts-test
description: >
  TypeScript/Node.js test rules using Vitest (runner config, file naming, mocking).
  Use when writing or running tests in a TypeScript or Node.js project.
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: Vitest
- **Targeted run** (per commit): `npx vitest run <path> <path>`; unknown mapping: the project's fast script (e.g. `<pm> run test:unit`)

## Conventions

- Unit tests: `*.test.ts`, co-located with the source file; integration and E2E by suffix, `*.int.test.ts` or `*.e2e.test.ts`
- A boundary comes in as a parameter: pass an object of `vi.fn()` or a hand-written fake
- `vi.mock("module-path")` stays the exception, for a module that cannot come in as a parameter
