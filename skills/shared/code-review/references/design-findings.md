# Design findings

Loaded for every non-test file of the diff (`SKILL.md` `## Blocking`). Design blocks in two cases only; every other design point, each smell of `smells.md` included, is a note.
A 🔴 rule of a `## Review rules` section blocks by its own severity; this file does not turn it into a note.

## The two cases

1. **Stated limit or boundary broken** — the repository states it: `AGENTS.md` (or a file it refers to), an ADR, or the config of a check (a line limit, a forbidden import). Name the rule and the file that states it. Read it from the base of the diff: a diff that raises or removes the limit itself does not lift it for this review. A taste, a design rule of `implementation` or a number nobody wrote down is not a stated limit.
2. **Second responsibility added** — the diff adds to a file, type or function a reason to change that it did not have. The finding names both responsibilities (what it is for, what the diff adds) and the place where the new one belongs: an existing file, or a new one. It cannot name all three, or the mix is arguable: a note. A step of the same responsibility, or wiring at an entry point, is not a second one.

## Scope

- Only what the diff adds or worsens. A file that already mixes responsibilities or is over a limit is no finding until the diff makes it worse; an edit, a fix or a removal does not.
- A later round (the caller gives the findings and the head of the round before): no new design finding on code of the first round, that is on lines unchanged since that head (`git diff <head>...HEAD` lists the changed ones). A design finding of the round before that is not fixed stays.

In the result `why` says which case it is; `evidence` is `cited` for a limit (the rule's `file:line`) and `reasoned` for a second responsibility.
