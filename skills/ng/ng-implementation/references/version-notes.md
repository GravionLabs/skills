# Angular 22.3 version notes

<!-- Derived from Google's Angular skill. Copyright 2026 Google LLC, MIT License. -->

Valid for Angular 22.3; review this file at each Angular major.

## Upgrades

- One major at a time with `ng update @angular/core @angular/cli`; needs TypeScript 6.0 (`>=6.0 <6.1`) and Node `^22.22.3 || ^24.15.0 || >=26`
- On-demand generators `@angular/core:<name>`: `control-flow`, `inject`, `signal-input-migration`, `signal-queries-migration`, `output-migration`, `service`, `ngclass-to-class`, `ngstyle-to-style`, `cleanup-unused-imports`, `self-closing-tags-migration`

## File naming

- The CLI option is `--file-name-style-guide 2016|2025`, default `2025`: `ng generate` writes `editor.ts` with class `Editor`; guards, interceptors, modules, pipes and resolvers get `-` as separator (`auth-guard.ts`)
- Existing files keep their names; the rule is "File naming" in `SKILL.md`

## Signals and resources

- `linkedSignal` takes a custom `set` since 22.1
- `resource({ params: () => ({...}), loader: async ({ params, abortSignal }) => ... })` is stable — the option is `params`, not `request`; always pass `abortSignal` to `fetch`
- `httpResource` is stable; with `HttpClient` (and interceptors) prefer it
- `rxResource` and other stream resources resolve synchronously when the source emits synchronously

## Signal Forms (`@angular/forms/signals`)

- Stable
- Never import `FormControl`/`FormGroup`/`FormBuilder` alongside it; there is no builder. `[formField]` is the directive
- Initial values must not be `null`/`undefined` (`''`, `0`)
- A field is a function: call it for state — `form.field().valid()`, `form().invalid()`. Exception: `form.items.length` (no parentheses)
- Rule callbacks take a context: `({ value }) => ...`, `({ state }) => state.touched()`; `applyWhen(path, condition, schemaFn)` needs 3 args; `applyEach(path, (item) => ...)` takes one
- No `[value]`, `min`, `max`, `readonly` attributes with `[formField]` — use `min()`, `max()`, `readonly()` rules
- `min()`/`max()` take numbers only; string values are rejected since 22.0
- `disabled`, `hidden`, `readonly`: passing a function directly is deprecated — use `{ when: ... }`
- `submit(form, action | options)`: `action` returns a Promise (async); the options may carry `onInvalid`
- `validateAsync` takes `params`, `factory`, a required `onError` and an optional `debounce`; `params` is `({ value }) => value()`
- `FieldState.getError()` reads one error; `reloadValidation` re-runs async validation; the `debounce()` rule delays validation
- Checkboxes bind to `boolean` only; there is no `FormState` — use `FieldState`
- Nested `@for`: no `$parent.$index`, use `let outerIndex = $index`

## Dependency injection

- `@Service()` declares a service (`@publicApi 22.0`)
- `injectAsync` injects lazily loaded dependencies (`@publicApi 22.0`)

## HTTP

- `FetchBackend` is the default backend; `withFetch()` is deprecated; use `withXhr()` when you need upload progress
- `reportProgress` is replaced by `reportUploadProgress` and `reportDownloadProgress`
- JSONP is deprecated (22.1)

## Router

- `paramsInheritanceStrategy` defaults to `'always'`
- `CanMatchFn` receives a required `currentSnapshot`
- `provideRoutes()` is removed; use `provideRouter`

## Templates and compiler

- `data-` attributes no longer bind inputs
- Two components matching one element is the error NG8023
- `?.` in templates yields `undefined` (not `null`)
- `strictTemplates` is `true` by default

## Angular Aria (`@angular/aria`)

- Install first: `npm install @angular/aria`
- Headless: you supply HTML and CSS; style via `[aria-expanded]`, `[aria-selected]`, `[aria-disabled]`, `[aria-current="page"]`
- Entry points: `@angular/aria/accordion|combobox|grid|listbox|menu|tabs|toolbar|tree`
- Combobox is stable; its `values` input was renamed to `value`
- Use the `ng*` directives instead of native `<select>` for these patterns
- Lazy-render heavy panels with `ngAccordionContent` / `ngTabContent` inside `ng-template`

## Preview and experimental APIs

Only on request; the API may change.

- Developer preview: `@boundary` blocks, router resources via `withRouterResources`, `withErrorBoundaries`
- Experimental: `debounced()`, WebMCP
