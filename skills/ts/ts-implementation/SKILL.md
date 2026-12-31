---
name: ts-implementation
description: 'TypeScript implementation and test rules (Vitest) extending `implementation`. Use when writing or changing TypeScript or Node.js code.'
metadata:
  requires: implementation
---

## Conventions

- Lint and format come from `setup-oxc-husky`; a project with another setup keeps it
- File naming: `kebab-case.ts`

## Design

Before a change that adds a file, a type or more than about 50 lines: read `references/design.md`; it adds to the shared `references/design.md` of `implementation`.

## Review rules

- 🔴 An import cycle
- 🟡 A barrel (`index.ts` that re-exports) inside a package
