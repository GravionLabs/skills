---
name: setup-oxc-husky
description: 'Set up oxlint, oxfmt, Husky pre-commit and format-on-save for a TS, Node or Angular project. Use when asked to add or migrate linting, formatting or pre-commit hooks.'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Set up oxlint and oxfmt with Husky for a plain TypeScript, Node.js or Angular project. Paths to `scripts/` and `templates/` are relative to this skill's directory. Decision and pilot results: ADR 0006 of GravionLabs/skills.

The versions of oxlint, oxfmt and oxlint-tsgolint are pinned (`$Versions` in the script): raise them together, only with a green lint probe, and none younger than the release-age delay. An Angular project also gets ESLint for templates, the probe (`lint-probe/`) and Stylelint.

## Steps

1. Ask: IDE (VS Code / WebStorm / both / none); for Angular the selector prefix (default `app`).
2. Show the plan: `pwsh scripts/Setup-Oxc.ps1 -WhatIf` (variant, packages, files created or kept, scripts, lint-staged, previous tools found).
3. Run it:

   ```powershell
   pwsh scripts/Setup-Oxc.ps1 [-ProjectType auto|ts|angular] [-SelectorPrefix app] [-Stylelint] [-IDE vscode]
   ```

   It installs the packages with pnpm or npm (detected from the lockfile / `packageManager` field) at exact versions, copies the configs unless they exist, initializes Husky, adds `lint-staged` and the `lint`, `lint:fix`, `format`, `format:check` scripts (existing scripts are kept and reported), and writes the IDE settings (VS Code: `oxc.oxc-vscode`).

4. Migrating a project: see `## Migration`.
5. Format the project once: `npx oxfmt`; commit that alone and put its hash into `.git-blame-ignore-revs`.
6. Verify: `pnpm lint` and `pnpm format:check` (npm: `npm run …`).

## Migration

- **From Biome: CSS rules move to Stylelint** (`declaration-block-no-duplicate-properties`, `selector-pseudo-element-no-unknown` with `ng-deep` allowed are in the template); run the script with `-Stylelint` in a plain TS project.
- **From Biome**: no migration tool for lint rules; map the rules of `biome.json` by hand (`useNodejsImportProtocol` → `unicorn/prefer-node-protocol`, `noExplicitAny` → `typescript/no-explicit-any`, `noNonNullAssertion` → `typescript/no-non-null-assertion`, `useTemplate` → `prefer-template`, `useImportType` → `typescript/consistent-type-imports`, `noFocusedTests` → `vitest/no-focused-tests`). `npx oxfmt --migrate=biome` keeps the format options but drops the `files.includes` allowlist: add ignore patterns for templates, fixtures and generated files.
- **From Prettier**: `npx oxfmt --migrate=prettier` (keeps the Angular parser override as `associations`).
- **From ESLint**: `npx @oxlint/migrate` converts the TypeScript rules; list the skipped ones in the PR. Angular: keep inline templates up to 3 lines and move longer ones to `.html` files (`component-max-inline-declarations` with `template: 3`); `processInlineTemplates` stays in the `**/*.ts` block of `eslint.config.mjs`.
- Remove the old tool, its config, ignore file, plugins and editor settings in the same change; never two formatters on the same files.

Report: summary, files created or changed, verify commands.
