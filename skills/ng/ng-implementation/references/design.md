# Design rules for Angular

Loaded by `ng-implementation`. They add to the shared `references/design.md` of `implementation` (which says what wins when rules collide) and to the design rules of `ts-implementation`.

## Features

- A folder per feature with its routes, loaded lazily.
  - Good: `{ path: 'orders', loadChildren: () => import('./orders/orders.routes') }`
- A feature does not import from another one; what two need moves to a shared folder or library.
  - Bad: `invoices/invoice-page.ts` imports `../orders/order-total`.
  - Good: both import `../shared/order-total`.

## Components

- A page (the routed component) reads state and calls services; the components below it have inputs and outputs only.
  - Bad: `order-row` injects `OrderStore` and deletes. Good: it takes `order = input.required<Order>()` and emits `removed`.
- No component calls `HttpClient`: a service owns the request.
  - Bad: `http = inject(HttpClient)` in `order-page.ts`. Good: the page calls `inject(OrderApi).load(id)`.
- Rules without Angular are plain functions with their own test, not methods of the component.
  - Bad: `discountFor(order)` as a method of `OrderPage`. Good: `discount.ts` with `discount.test.ts`.
- A template with several sections that have state of their own is several components.
  - Bad: one page holds the filter fields, the selection of a list and the draft of an edit form.
  - Good: `order-filter`, `order-list` and `order-editor`, joined by the page.

## A check, for a repository that wants one

This skill installs nothing and sets no limit by itself; add a check only when the project asks for it.

- Cycles: oxlint `import/no-cycle` (needs `import` in `plugins`; type-only imports count only with `ignoreTypes: false`).
- File length: oxlint `max-lines`, with the number the project chooses.
- Borders between features: dependency-cruiser (rules on the resolved files), or oxlint `no-restricted-imports` with `patterns` (matches the specifier as written).
- `HttpClient` in components: `no-restricted-imports` on `@angular/common/http` in an `overrides` entry for the component files.
