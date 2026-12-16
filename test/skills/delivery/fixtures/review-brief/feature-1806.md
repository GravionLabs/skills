# #1806 [Feature] A faster and cheaper deliver loop

## Overview

The new loop (`deliver-loop`, `deliver@3`, #1766) saves GitHub calls but is the slowest and not the cheapest way in the comparison #1787. Make it as fast as the old loop and cheaper, without more GitHub calls and with the same review quality.

## Background

Three measured runs per way on the same six issues (#1787, procedure in `GravionLabs/compare`):

|                           | old loop | new loop |  lead in poimen   |
| :------------------------ | :------: | :------: | :---------------: |
| time per run              | 13.4 min | 17.6 min |     11.5 min      |
| cost per run (API prices) |  $2.13   |  $3.61   |       $5.36       |
| GitHub calls              |   ~949   |   377    | ~86 `gh` commands |

The new loop loses its time between approval and merge and to a conflict it causes itself; its cost is mostly the Opus reviews, which read skill files first.

## Scope

**In scope**

- Reviews of the loop without reading skill files, a short review after a conflict rework, and the first review on the tier of the issue (#1804).
- Merging an approved, green pull request within about a minute, and not starting issues that touch the same file at once (#1805).
- One measured run per PBI on a fresh copy with `scripts/run-one` of `GravionLabs/compare`.

**Out of scope**

- The lead in poimen.

## Definition of Done

- #1804 and #1805 are merged.
- A measured run of the new loop on a fresh copy takes at most 14 min and costs at most $2.50, with all six issues merged and at most 400 GitHub calls.
