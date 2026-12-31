# Expected risk of a PBI

Every PBI and Bug the planner creates carries a `## Risk` section. It is for the owner who sets `ready`: the summary shows it, and the answer accepts it.

```markdown
## Risk

Level: high. Adds a persisted file format for the run data: an old reader fails on it.
```

## Assess

Ask what could break, and for whom. The levels are in `github-pull-request` `references/risk.md`.

- Name the cause in one sentence (the format, the migration, the permission), not the level alone.
- `Level: <level>.` is one of the three words, outside a code fence.

## Accepted high risk

The owner accepts a risk with the answer that sets `ready` (`ready.md`, `## Ready summary`, [ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)): the summary shows the cause sentence of `## Risk` per leaf. No level hands a pull request over (#1459).
