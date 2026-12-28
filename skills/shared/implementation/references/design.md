# Design rules

Loaded by `SKILL.md` `## Design`, before the first edit. They hold in every language.

## What comes first

When rules collide, the first of these wins:

1. An ADR or `AGENTS.md` of the project (and the files it refers to).
2. The `<lang>-implementation` or `<lang>-test` skill.
3. This file.

The exceptions of `SKILL.md` `## Project deviations` stay in force.

## Rules

- **Decide the place first.** Before the first edit, say where the code belongs and look for an
  existing home: search for the concept, not only the name. Extend what owns it.
- **One reason to change** per file, type and function.
- **Another responsibility, another file.** When the existing file has a different responsibility,
  put what is new into a file of its own. Being close or convenient is no reason to add it there.
- **Dependencies point from detail to rule**, never in a circle: the business rule does not import
  the database, the framework or the UI that uses it.
- **I/O at the edge, rules without I/O.** Read, decide, write: the deciding part takes values and
  returns values, the current time included, so a test needs no fake.
- **An entry point only maps.** An endpoint, a controller, a command or `main` turns input into a call
  and the result into an answer; it holds no rule.
- **The database is reached through interfaces declared by their user**, with only the methods used
  there, never one that mirrors the whole store. Which test covers what: `test-quality.md`
  `## Which test for what`.
- **No abstraction without a second use today.** No interface, base class, option or hook for a case
  that does not exist yet. A fake or mock that takes the database or another system out of the tests
  of a flow is such a use; a rule that already takes values needs neither it nor an interface.
- **Small public surface.** Export only what a caller uses now.
