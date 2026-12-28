# Design rules for TypeScript

Loaded by `ts-implementation`. They add to the shared `references/design.md` of `implementation`, which also says what wins when rules collide.

## Rules

- An `index.ts` is the surface of a package (`exports`), not of every folder: inside the package a sibling imports the module itself (`../orders/total.js`).
- What two modules of a cycle need moves to a module that imports neither.
- Types stand with the code that owns them, not in one `types.ts`.
- Functions and plain data first; a class only for state with a life (a connection, a cache, a subscription).
- A rule is a function of its own that takes plain values, the time included, and returns a value: `isOverdue(invoice, now)`. It is not written inside the function that calls the store, and its unit tests call it directly.
- The flow around it reads, calls the rule and writes. It takes the database as a type with only the methods it calls (`{ findInvoice, saveReminder }`), not the `Pool` or client of the driver; its few unit tests pass an object of `vi.fn()` or a fake.
- External data (HTTP, file, environment, message) is checked at the edge with Zod and typed from the schema (`z.infer`), never cast with `as`.

## A check, for a repository that wants one

This skill installs nothing and sets no limit by itself; add a check only when the project asks for it.

- Cycles: oxlint `import/no-cycle` (needs `import` in `plugins`; type-only imports count only with `ignoreTypes: false`).
- File length: oxlint `max-lines`, with the number the project chooses.
- Borders: dependency-cruiser (rules on the resolved files, `circular` included), or oxlint `no-restricted-imports` with `patterns` (matches the specifier as written).
