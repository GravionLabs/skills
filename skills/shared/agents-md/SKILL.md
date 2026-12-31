---
name: agents-md
description: 'Structure and size the AGENTS.md of a repository: a root file with a budget, short files in folders, no reference files. Use for "write AGENTS.md", "AGENTS.md is too big", "where does this rule go".'
metadata:
  requires: ratchet
---

A repository has one `AGENTS.md` at its root for what almost every task needs, and a short `AGENTS.md` in a folder for what holds only there. It has no reference files that an `AGENTS.md` tells a session to read.

## When to use

- A repository has no `AGENTS.md`, or one is over its budget or is a map of the code.
- A rule needs its place, or a repository still has `docs/agents-md-refs/`.
- Not for the content of a style guide (`ui-styleguide`) or decisions (`adr`).

## What may stand in an AGENTS.md

A statement stands in an `AGENTS.md`, at the root or in a folder, only if all three hold:

- A session that changes the files it is about damages something or delivers something wrong without it.
- No compiler, linter, test, hook or check of the pull request reports that.
- The code, its comments and the documents of that folder do not show it.

In doubt it is left out. Never in it: how something works, how-tos, lists of files, reasons, history, pointers to documents ("before X, read Y"), and the state of work (built so far, missing, planned).

Auditing an existing file: read `references/audit.md` first.

## Root file

Copy `templates/AGENTS.md` and fill it from the repository. It has at most **8 000 characters**. Do not raise the limit: delete what the three conditions do not admit, and move what holds for one folder into the file of that folder.

## File in a folder

What holds only for a folder goes into `<folder>/AGENTS.md`, for example `tests/AGENTS.md` for what holds when writing tests. A title line, then rules, one per line; nothing the root says; at most **2 000 characters**. Prefer few files, on folders a session works in.

## Moving away from reference files

A repository with `docs/agents-md-refs/`: apply the three conditions to each statement in it, put what stays into the `AGENTS.md` of the folder it holds for, then delete the folder and every line that names it.

## Check

```powershell
node scripts/check-agents-md.mts [repo] [--exclude <folder>] [--json]
```

It counts the root file and each file in a folder against its limit and fails while `docs/agents-md-refs/` exists. Each problem names its fix. A `hint` line marks wording that reads like the state of work: delete the statement unless it is a rule.

## Ratchet

A file over its limit may not grow while it is slimmed: copy `templates/check-agents-md-size-ratchet.mts` into the ratchet directory of the repository (skill `ratchet`, found by its runner).
