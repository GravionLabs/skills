# Design rules for Angular

Loaded by `ng-implementation`. They add to the shared `references/design.md` of `implementation` (which says what wins when rules collide) and to the design rules of `ts-implementation`.

## Features

- A folder per feature with its routes, loaded lazily with `loadChildren`.
- A feature does not import from another one; what two need moves to a shared folder or library.

## Components

- A page (the routed component) reads state and calls services; the components below it, a form too, have inputs and outputs only: `order-row` takes `order = input.required<Order>()` and emits `removed`.
- No component calls `HttpClient`: a service owns the request, and the page calls `inject(OrderApi).load(id)`. Tests of a page replace that service; `HttpTestingController` is only for the service.
- A rule is a plain function in a file without Angular that takes values, the time included: `discountFor(order, now)` in `discount.ts`, not a method or a `computed` of the component. Its unit tests call it directly and cover its cases, without TestBed.
- Tests with TestBed are clearly fewer than those of the rules, all components together: one per thing only a rendered component shows (the form or the reason, a click, an output), never another case of a rule.
- A template with several sections that have state of their own is several components, joined by the page.

## A check, for a repository that wants one

This skill installs nothing and sets no limit by itself; add a check only when the project asks for it. Cycles, file length and borders: `ts-implementation` `references/design.md`.

- `HttpClient` in components: oxlint `no-restricted-imports` on `@angular/common/http` in an `overrides` entry for the component files.
