# Expected risk of a PBI

Every PBI and Bug the planner creates carries a `## Risk` section ([ADR 0020](https://github.com/GravionLabs/skills/blob/main/docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md)). Its level is the floor of the `## Risk` of the pull request: `deliver` states at least that level, the guard, the merge gate and the review tier read both.

```markdown
## Risk

Level: high. Adds a persisted file format in the vault: an old reader fails on it.
```

## Assess

Ask what could break, and for whom. Levels as in `github-pull-request` `references/risk-and-proof.md`:

| Level  | Changes                                                                                                                                                                                                    | Example                                                             |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| low    | docs, tests, an internal refactor with tests                                                                                                                                                               | Clarify the planner skill text                                      |
| medium | a behavior change inside one module, or an additive, backward-compatible change of a public interface                                                                                                      | Add an optional field to a protocol message that old clients ignore |
| high   | a breaking change of a public interface, a persisted format or a migration, authentication, authorization or security, deleting or overwriting user data, writing outside the repository, a protected path | Add a persisted file format in the vault: an old reader fails on it |

- Backward-compatible: an old reader keeps working and no existing field, command or tool changes meaning. A new optional field, request, command or read-only tool that changes no existing behavior is `medium`; a change that breaks an old client is `high`.
- Several levels meet: the highest wins.
- The same table is in `github-pull-request` `references/risk-and-proof.md`; the rule is [ADR 0021](https://github.com/GravionLabs/skills/blob/main/docs/adr/0021-an-additive-backward-compatible-interface-change-is-medium-risk.md), an amendment of [ADR 0020](https://github.com/GravionLabs/skills/blob/main/docs/adr/0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md).
- Name the cause in one sentence (the format, the migration, the permission), not the level alone.
- `Level: <level>.` is one of the three words, outside a code fence; the line the gates read.

## Accepted high risk

A high risk is handed to a person at the merge. A person who accepts it at refinement adds the line `Merge: lead.` to the `## Risk` of the PBI; the lead then merges. Never add it on your own: it records a decision of a person; the block **Risks to accept** (below) is where the person decides. It has no effect below `Level: high.`, and protected paths still hand over.

## Risks to accept

`plan` (interactive, before the approval) and `refine <nr>` (a Feature, or a milestone with its leaves) end with one block, **Risks to accept**, when at least one item is `high` and carries neither `Merge: lead.` nor the label `interactive`. An item at `medium` or `low` never appears in it. Read the existing children too, open ones only.

Per item one row: id or plan id, title, the cause (the sentence of `## Risk`), what could break and for whom, the backout, and what the review checks for it.

Then one question for all of them (`grill-me` style), three answers:

- **accept all**: every item of the block gets `Merge: lead.`
- **accept these** (a list of ids): the listed items get `Merge: lead.`; items not named count as "merge myself"
- **merge myself**: the item gets the label `interactive` and stays out of the unattended loop; the batch run delivers it

Write the answer: on creation into the body (`## Risk`, line `Merge: lead.`), for an existing issue by editing its body (`gh api -X PATCH`) or `gh issue edit --add-label interactive`. `slicing.md` orders these items first.

Non-interactive mode (a workflow subagent): return the block as one entry of `questions[]` (options `accept all`, `accept these`, `merge myself`; recommended `merge myself`; `blocks` the item ids) and write nothing.
