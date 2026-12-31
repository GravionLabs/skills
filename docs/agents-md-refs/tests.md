# Tests

- Repository files outside `skills/` (workflows, `.github/`, `scripts/`): `test/repo/`. Helpers shared by several test directories: `test/helpers/`.
- Time budget: no test file above 15 s summed test time (`pnpm vitest run <path> --reporter=json`, sum of `assertionResults[].duration`). A file above it is cut before new cases are added: per script one happy path, one case per distinct behavior branch, the error cases; data variants of one branch are one `it.each` table on a shared worker or are dropped; fixtures are built once in `beforeAll`.
- Temp files: a process a test starts with its own `env` passes `TMPDIR` on.
- Resolve repo files from `__dirname` (`path.resolve(__dirname, '../../../skills/<group>/<name>/...')` in `test/skills/<group>/`).
- Prose pins: a test of skill content checks structure (frontmatter, sections present, links and named scripts resolve, a script's output), not wording. The wording of a rule that must not be lost becomes a section-presence check (headings) or a behavior eval. A script test must fail when every imported function returns `undefined`; if it would still pass, it asserts nothing.
