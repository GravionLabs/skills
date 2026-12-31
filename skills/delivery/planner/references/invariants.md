# Invariants for async and stateful items

## Checklist

1. A state change and its side effect (message, event, file) are atomic or compensated.
2. An error in the error or fallback handler leaves nothing in an intermediate state.
3. Every external process or network call has a timeout.
4. Background work can be awaited in tests.
5. Every background error is logged and mapped to a defined state.

## Wording

Include only the items that apply, each worded for that item (named state, function, table, file), never the generic list.

## Placement

- PBI body only: template sections, then `## Invariants` directly before `## Risk` (before `## Definition of Done` in an older body). This holds for every item of level `pbi`, a split of a PBI or Bug and a description plan included.
- `refine <nr>` on a PBI or Bug places the section at the same position in the refined body.
