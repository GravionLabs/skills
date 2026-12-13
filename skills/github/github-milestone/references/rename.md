# rename

`rename <name> <new title>` (open milestones only, e.g. migrating legacy `0.2.0` to `M002 (0.1.1)`, the version taken from the new title) → `renamed: true` reports `renamed <previousTitle> to <title>`. The new title must be `M<nnn> [<Topic>] [(x.y.z)]`; an unknown or closed milestone, a taken title, an invalid title and a changed `M<nnn>` number are exit 1 and nothing changes.

## Gotchas

- `rename` changes only the title of one open milestone (never the number of an `M<nnn>`, the due date or its issues).
