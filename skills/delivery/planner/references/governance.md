# Governance: ADR and spec rules

Loaded only when `.agents/config.json` has `governance` (names: `adrDir`, `adrPaths`, `specDir`, `specMap`, see `site/usage/project-config.md`). Without it planning and refinement are unchanged and this file is not read.

## Decision PBI

An item (planned, or a PBI being refined) needs a decision when it:

- touches a path matching a `governance.adrPaths` glob,
- adds a service (a new top-level folder that no `specMap` glob matches, see `skills/shared/implementation/references/specs.md`),
- adds an external dependency,
- needs an architecture choice that lasts (`slicing.md`, "Architecture") and that no ADR or `AGENTS.md` has decided, or
- reverses an accepted ADR.

Such an item gets a separate decision PBI:

- title `docs: ADR <topic>`, label `needs-decision`;
- acceptance criterion `ADR (the next free ADR number) with Status: Proposed`, same wording as `github-issue` `references/decisions.md`; never a fixed ADR number;
- the implementing item lists the decision PBI in `blocked_by` (in a plan: its plan id, for an existing issue: its number).

Open questions of the decision go through `grill-me` first. Answers the user settles in the session go under `## Decisions` of the decision PBI (`<question> — <answer>`); the ADR still carries `Status: Proposed`, the owner accepts it.

## Spec criterion

An item whose files match a `governance.specMap` glob names the spec file in its body (`Spec: <specDir>/<name>.md`) and gets the acceptance criterion (`<spec>` is that spec file):

```markdown
- [ ] spec updated or `no spec change needed: <spec>` noted
```

The wording is exact; CI and `code-review` look for `no spec change needed:`.

## Scenario criteria

Applies when the `Spec:` file of an item is a capability spec: it has `## Requirements`, or it does not exist yet and the item creates it (`skills/shared/implementation/references/spec-scenarios.md`). A service spec (no `## Requirements`) is unaffected.

Every behavior the item adds, changes or removes is one acceptance criterion:

```markdown
- [ ] Scenario (added|changed|removed): <requirement> / <scenario name> — WHEN <trigger> THEN <outcome>
```

- `changed` and `removed`: read the spec file and use the requirement and scenario name it has today.
- `added`: name an existing requirement or a new one.
- Criteria that are not behavior (docs, tests for existing behavior, refactoring) stay plain bullets.
- An item without a behavior change gets no scenario criterion; it keeps only the spec criterion above.

## Readiness

A PBI under `adrPaths` without an `ADR (the next free ADR number) with Status: Proposed` criterion, or without a blocking decision PBI in `blocked_by`, is not ready (`references/ready.md`). In `refine` the missing point goes to `grill-me` like any other gap, and the decision PBI is created only after approval.

A PBI whose `Spec:` file is a capability spec and whose behavior criteria are not in the form of `## Scenario criteria` is not ready. In `refine` the missing scenarios go to `grill-me` like any other gap.
