# Tests

- Repository files outside `skills/` (workflows, `.github/`, `scripts/`): `test/repo/`. Helpers shared by several test directories: `test/helpers/` (no `.test.ts` suffix).
- One Vitest project (`vitest.config.ts`): `test/repo/` and `test/skills/`, 30 s test and hook timeout. `pnpm test` runs everything, `test:ci` adds coverage, `test:watch` watches.
- Time budget: no test file above 15 s summed test time (`pnpm vitest run <path> --reporter=json`, sum of `assertionResults[].duration`). A file above it is cut before new cases are added: per script one happy path, one case per distinct behavior branch, the error cases; data variants of one branch are one `it.each` table on a shared worker or are dropped; fixtures are built once in `beforeAll`.
- Temp files: `test/helpers/pwsh-cache-global.ts` points `TMPDIR`, `TEMP` and `TMP` at a folder of the run and removes it at the end. A process a test starts with its own `env` passes `TMPDIR` on.
- Targeted run: `pnpm vitest run <path>`.
- Resolve repo files from `__dirname` (`path.resolve(__dirname, '../../../skills/<group>/<name>/...')` in `test/skills/<group>/`).
- Prose pins: a test of skill content checks structure (frontmatter, sections present, links and named scripts resolve, a script's output), not wording. A prose pin is `expect(<x>).toContain|toMatch|not.toContain|not.toMatch(<string or regex literal>)` where `<x>` holds text read from a file under `skills/`. The wording of a rule that must not be lost becomes a section-presence check (headings) or a behavior eval. A script test must fail when every imported function returns `undefined`; if it would still pass, it asserts nothing.
