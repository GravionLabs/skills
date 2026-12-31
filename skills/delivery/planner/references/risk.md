# Expected risk of a PBI

The `## Risk` section of a PBI or Bug is for the owner who sets `ready`: the summary shows it, and the answer accepts it (`ready.md`, `## Ready summary`).

```markdown
## Risk

Level: high. Adds a persisted file format for the run data: an old reader fails on it.
```

## Assess

Ask what could break, and for whom. The levels are in `github-pull-request` `references/risk.md`.

- Name the cause in one sentence (the format, the migration, the permission), not the level alone.
- `Level: <level>.` is one of the three words, outside a code fence.
