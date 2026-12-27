---
name: ts-implementation
description: 'TypeScript implementation and test rules (Vitest) extending `implementation`. Use when writing or changing TypeScript or Node.js code.'
metadata:
  requires: implementation
---

## Framework

- **Tests**: Vitest — see `ts-test`
- **Format/Lint**: oxfmt + oxlint (`setup-oxc-husky`, ADR 0006 of GravionLabs/skills); projects not yet migrated keep Biome or ESLint + Prettier

## Imports

- ES modules only — `import` not `require`
- Relative imports carry the `.js` extension (`import { foo } from "../foo.js"`) only when `moduleResolution` is `NodeNext`/`Node16`; with `bundler` (Vite, Angular) follow the project

## Conventions

- Async: `async/await` only, no raw `.then()`.
- File naming: `kebab-case.ts`.

## Design

Before a change that adds a file, a type or more than about 50 lines: read `references/design.md` (borders and cut in TypeScript); it adds to the shared `references/design.md` of `implementation`.

## Review rules

- `strict: true` in `tsconfig.json`
- ESM `import` only; `path.join`/`path.resolve` for file paths
- Tests follow `ts-test`
- 🔴 An import cycle
- 🟡 A barrel (`index.ts` that re-exports) inside a package
