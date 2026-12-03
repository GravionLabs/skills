# Expected risk of a PBI

Every PBI and Bug the planner creates carries a `## Risk` section ([ADR 0020](https://github.com/GravionLabs/skills/blob/main/docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md)). Its level is the floor of the `## Risk` of the pull request: `deliver` states at least that level, the guard, the merge gate and the review tier read both.

```markdown
## Risk

Level: high. Adds a persisted file format in the vault: an old reader fails on it.
```

## Assess

Ask what could break, and for whom. Levels as in `github-pull-request` `references/risk-and-proof.md`:

| Level  | When the PBI plans                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------ |
| low    | docs, tests, an internal refactor with tests                                                                             |
| medium | a behavior change inside one module                                                                                      |
| high   | a persisted format, data or a migration, authentication or authorization, security, a public interface, a protected path |

- Several levels meet: the highest wins.
- Name the cause in one sentence (the format, the migration, the permission), not the level alone.
- `Level: <level>.` is one of the three words, outside a code fence; the line the gates read.

## Accepted high risk

A high risk is handed to a person at the merge. A person who accepts it at refinement adds the line `Merge: lead.` to the `## Risk` of the PBI; the lead then merges. Never add it on your own: it records a decision of a person. It has no effect below `Level: high.`, and protected paths still hand over.
