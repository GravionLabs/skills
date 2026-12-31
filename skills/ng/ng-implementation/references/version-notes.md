# Angular 22.3 version notes

<!-- Derived from Google's Angular skill. Copyright 2026 Google LLC, MIT License. -->

Valid for Angular 22.3; review this file at each Angular major.

## Upgrades

- One major at a time with `ng update @angular/core @angular/cli`; needs TypeScript 6.0 (`>=6.0 <6.1`) and Node `^22.22.3 || ^24.15.0 || >=26`
- On-demand generators `@angular/core:<name>`: `control-flow`, `inject`, `signal-input-migration`, `signal-queries-migration`, `output-migration`, `service`, `ngclass-to-class`, `ngstyle-to-style`, `cleanup-unused-imports`, `self-closing-tags-migration`

## Signals and resources

- `linkedSignal` takes a custom `set` since 22.1
- `resource({ params: () => ({...}), loader: async ({ params, abortSignal }) => ... })` is stable — the option is `params`, not `request`; always pass `abortSignal` to `fetch`
- `httpResource` is stable; with `HttpClient` (and interceptors) prefer it
- `rxResource` and other stream resources resolve synchronously when the source emits synchronously

## Signal Forms (`@angular/forms/signals`)

- Initial values must not be `null`/`undefined` (`''`, `0`)
- A field is a function, call it for state: `form.field().valid()`. Exception: `form.items.length` (no parentheses)
- No `[value]`, `min`, `max`, `readonly` attributes with `[formField]` — use `min()`, `max()`, `readonly()` rules
- `disabled`, `hidden`, `readonly`: passing a function directly is deprecated — use `{ when: ... }`
- `validateAsync` needs `onError`; `reloadValidation` re-runs async validation
- Checkboxes bind to `boolean` only

## Dependency injection

- `@Service()` declares a service (`@publicApi 22.0`)
- `injectAsync` injects lazily loaded dependencies (`@publicApi 22.0`)

## HTTP

- `FetchBackend` is the default backend; use `withXhr()` when you need upload progress

## Router

- `paramsInheritanceStrategy` defaults to `'always'`

## Templates and compiler

- `?.` in templates yields `undefined` (not `null`)

## Preview and experimental APIs

Only on request; the API may change.

- Developer preview: `@boundary` blocks, router resources via `withRouterResources`, `withErrorBoundaries`
- Experimental: `debounced()`, WebMCP
