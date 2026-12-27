# Design rules for TypeScript

Loaded by `ts-implementation`. They add to the shared `references/design.md` of `implementation`, which also says what wins when rules collide.

## Borders

- The module is the border: export only what another module uses. An `index.ts` is the surface of a package, not of every folder.
  - Bad: `orders/index.ts` with `export * from './total.js'`, imported by a sibling folder of the same package.
  - Good: the sibling imports `../orders/total.js`; only the entry the package publishes (`exports`) re-exports.
- No import cycles.
  - Bad: `order.ts` imports `customer.ts`, which imports `order.ts`.
  - Good: what both need moves to a module that imports neither, or one side takes it as a parameter.
- Types stand with the code that owns them, not in one `types.ts`.
  - Bad: `types.ts` holds `Order`, `Customer` and `MailOptions`. Good: `Order` is exported by `order.ts`.

## Cut

- Functions and plain data first; a class only for state with a life (a connection, a cache, a subscription).
  - Bad: `new PriceCalculator().total(items)`. Good: `total(items)`.
- I/O and time come in as parameters.
  - Bad: `const isOverdue = (i: Invoice) => i.due < new Date();`
  - Good: `const isOverdue = (i: Invoice, now: Date) => i.due < now;`
- External data (HTTP, file, environment, message) is checked at the edge (Zod) and typed from there.
  - Bad: `const order = (await res.json()) as Order;`
  - Good: `const order = Order.parse(await res.json());` with `type Order = z.infer<typeof Order>`.

## A check, for a repository that wants one

This skill installs nothing and sets no limit by itself; add a check only when the project asks for it.

- Cycles: oxlint `import/no-cycle` (needs `import` in `plugins`; type-only imports count only with `ignoreTypes: false`).
- File length: oxlint `max-lines`, with the number the project chooses.
- Borders: dependency-cruiser (rules on the resolved files, `circular` included), or oxlint `no-restricted-imports` with `patterns` (matches the specifier as written).
