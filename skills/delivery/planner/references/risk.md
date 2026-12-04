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

The owner accepts a risk with the answer that sets `ready` (`ready.md`, `## Ready summary`, [ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)): the summary shows the cause sentence of `## Risk` per leaf. `Merge: lead.` is superseded for a ready issue; an issue without a valid ready mark keeps the rule of ADR 0020: a high risk is handed to a person at the merge, and a line `Merge: lead.` is a decision of a person, never added on your own.
