---
name: ng-implementation
description: 'Angular 22.3+ implementation and review rules (standalone, signals, DI, forms). Use when writing or changing Angular code.'
license: MIT
metadata:
  requires: implementation
---

Paths to `references/` are relative to this skill's directory.

## Before writing code

- Run `ng version` first; conventions differ between majors. If it fails, use `npx @angular/cli@latest`. Below 22.3: report it and propose the upgrade (`references/version-notes.md`, Upgrades); do not upgrade in passing.
- Generate with `ng generate`, then `ng build` immediately and fix errors before continuing.
- Do not guess APIs: use the Angular CLI MCP server or angular.dev. If the server is not configured, add the command `npx -y @angular/cli mcp` to the MCP config of the client.
- If upgrading, or working with Signal Forms, `linkedSignal`/`resource`, the router or removed and deprecated APIs → read `references/version-notes.md`.

The basics are in the official `angular-developer` skill (dependency `angular/skills`).

## Design

Before a change that adds a file, a type or more than about 50 lines: read `references/design.md`; it adds to the shared `references/design.md` of `implementation`.

## Conventions

- Forms: Signal Forms (`@angular/forms/signals`, `form()`) for new forms; Reactive Forms stay in existing code, no rewrite in passing
- Feature state uses `@ngrx/signals`, not `@ngrx/store`
- No explicit `changeDetection` (OnPush is the default); `ChangeDetectionStrategy.Eager` only with the reason in a comment
- New singleton services with `@Service()`; existing `@Injectable({ providedIn: 'root' })` stay (`ng generate @angular/core:service` migrates on request)
- Host bindings and listeners in the `host` object, not `@HostBinding`/`@HostListener`; `[class]`/`[style]` bindings, not `ngClass`/`ngStyle`; no `CommonModule`
- `provideHttpClient()` without `withFetch()` (fetch is the default); `withXhr()` only for upload progress
- Styles: a new project uses plain CSS; an existing one follows `angular.json` or its `AGENTS.md`
- Lint and format come from `setup-oxc-husky`; a project with another setup keeps it
- Templates: an inline `template:` of at most 3 lines is allowed, a longer one goes to a `.html` file (`templateUrl`; ADR 0019 of GravionLabs/skills)
- `@gravionlabs/helix-ui` in `package.json` → load `ng-helix` (if missing: see `implementation`)

## File naming

- Create files with `ng generate`: it applies the suffixes `angular.json` declares in `schematics`. Existing files with other names are no reason to deviate; a rename is its own refactor
- A name that shadows a DOM/JS global (`Document`, `History`, `Location`, `Storage`, …) or collides with another class is named by intent (`DocumentStore`, `NavHistory`)

## Libraries

- `ng generate library <name> --prefix=<prefix>` inside the workspace
- `public-api.ts` is the single export surface; no deep imports
- `@angular/build:library` (generator default, no `ng-package.json`): the `exports` of the library `package.json` point to `src/public-api.ts`; the deprecated `@angular/build:ng-packagr`: `lib.entryFile` of `ng-package.json` does
- Verify with `ng build <lib>` before the task is complete

## Review rules

- 🔴 An import cycle
- 🔴 A component that calls `HttpClient`
- An import from another feature: 🔴 where the project states the border (`AGENTS.md`, ADR, check config), else 🟡
- 🟡 A barrel (`index.ts` that re-exports) inside a package
- 🟡 A convention above is broken and no linter reports it
- 🟡 A new form built with Reactive Forms instead of Signal Forms
- Subscriptions cleaned up via `DestroyRef` / `takeUntilDestroyed`
- ARIA labels and `alt` text on interactive elements and images
- `@gravionlabs/helix-ui` in `package.json` → apply the review rules of `ng-helix`
