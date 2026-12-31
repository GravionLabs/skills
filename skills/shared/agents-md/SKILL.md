---
name: agents-md
description: 'Structure, size and maintain an AGENTS.md: character budget, reference files, admission rule for new rules. Use for "write AGENTS.md", "AGENTS.md is too big" or "add a rule to AGENTS.md".'
metadata:
  requires: ratchet
---

`AGENTS.md` holds only the rules every task needs. Everything else lives in reference files that `AGENTS.md` names with the condition for reading them.

## When to use

- A repository has no `AGENTS.md`, or its `AGENTS.md` is over budget or is a map of the code.
- Someone wants to add a rule: apply the admission rule first.
- Not for the content of a style guide (`ui-styleguide`) or decisions (`adr`).

## Target structure of a root file

Copy `templates/AGENTS.md` and fill it from the repository; each section says what belongs in it.

## Budget

A root or nested `AGENTS.md` and a reference file under `docs/agents-md-refs/` have at most **8 000 characters** each; the check counts. Do not raise the limit: remove what the admission rule would not admit today, move the rest out.

## Admission rule

Rules are traps to avoid, not maps to follow. A new rule is admitted only when it is:

- non-obvious: an agent would not find it by reading the code,
- repeatedly encountered: it has cost time more than once,
- specific enough to act on: it names the file, command or condition,
- not enforceable: no formatter, linter, test, ratchet or gate check can enforce it. One that can becomes that check, with a failure message that names the fix; the prose is not added, and prose next to an existing check is removed.

An agent never adds a rule to `AGENTS.md`; the owner adds one, by the admission rule.

Auditing an existing file: read `references/audit.md` first.

## No state of work

An `AGENTS.md`, nested ones and its reference files included, never holds the state of work: what is built so far, what is missing, what is planned. Code and issues show it. Such a line is soon wrong, costs every session context and is a merge conflict when sessions update it. Edit `AGENTS.md` only when a statement in it became wrong.

```markdown
Bad: | `packages/format` | file format: model and validation so far, export not yet |
Good: | `packages/format` | file format: model, validation, export |
```

## Moving a section out

When the file is over budget or a section is only needed for some tasks:

1. Pick the section that is not needed by every task.
2. Move it to `docs/agents-md-refs/<topic>.md`, one topic per file, no reference file that requires another.
3. Replace it in `AGENTS.md` with one line under `## Read before`: `before <changing X>, read <file>`.
4. Run the check again until the file is within the budget.

## Check

```powershell
node scripts/check-agents-md.mts [repo] [--json]
```

Each problem names its fix. A `hint` line marks wording that reads like the state of work: delete the statement unless it is a rule.

## Ratchet

A file over its budget may not grow while it is slimmed: copy `templates/check-agents-md-size-ratchet.mts` into the ratchet directory of the repository (skill `ratchet`, found by its runner).
