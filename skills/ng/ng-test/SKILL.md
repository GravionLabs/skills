---
name: ng-test
description: 'Angular test rules with Vitest and TestBed (components, signals, mocking, async). Use when writing or running tests in Angular.'
---

## Prerequisites

- Angular 22.3+
- The `test` target uses the builder `@angular/build:unit-test` (Vitest is its default runner; `ng new` writes it, with `vitest`, `jsdom` and `"test": "ng test"`)
- A project below Angular 22.3 or still on Karma: report it and propose `ng update`; no fallback rules. Karma is deprecated for new projects; migrate with `ng generate @schematics/angular:refactor-jasmine-vitest` (specs) and the `ng update` migration `migrate-karma-to-vitest` (config)

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: Vitest through the builder; `tsconfig.spec.json` has `types: ["vitest/globals"]`
- **Targeted run** (per commit): `ng test --include <path>` for the spec files of the changed paths, `--filter <name>` narrows by test name; unknown mapping: the project's fast/unit script
- **Browser mode**: `ng test --browsers chromiumHeadless` with `@vitest/browser-playwright`
- **Own Vitest config**: a hand-written root `vitest.config.ts` only through the builder option `runnerConfig`; never run `npx vitest` directly

## Which test for what

- **A rule: a plain function test, most tests.** The rule takes values (the current time too) and returns a value; one inside a component, template or service moves out first. No TestBed.
- **A page: TestBed with its service replaced, few tests.** What is shown, what a click changes; none of the cases of the rule.
- **A component below the page, a form too:** it injects no service, so its test sets inputs and listens to outputs.
- **The service (`@Service()`) that owns a request: `HttpTestingController`**, only there.

## Gotchas

- A service the code injects is replaced through `providers` (`{ provide: OrderApi, useValue: { load: vi.fn() } }`) with `vi.fn` or a hand-written fake, both equal; which when: `implementation` `references/test-quality.md`
- TestBed is zoneless by default: `await fixture.whenStable()` after state changes (`fixture.detectChanges()` for a synchronous pass); `TestBed.tick()` runs pending effects; `TestBed.getLastFixture()` returns the fixture the test created last
- Timers: `vi.useFakeTimers()`; `fakeAsync`/`tick()` only when the project still uses zone.js and loads the polyfill `zone.js/plugins/vitest-patch`
- `rxResource` resolves synchronously when its source does: no wait needed

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 `expect(component).toBeTruthy()` as the only assertion (the generated "should create" test)
- 🔴 Only spy-call assertions (`toHaveBeenCalled…`) on an injected fake, unless the call is the result (a sent message)
- 🟡 Layout or interaction claimed from static markup or class strings (`classList.contains(…)`)
