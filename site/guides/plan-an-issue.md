# Plan an issue with planner and grill-me

`planner` plans an issue one level down, `grill-me` asks you the open decisions, and after you approve, `github-issue` creates the issues. Planning edits no source files.

## What "one level down" means

| You plan   | Plan items                                                                                                  |
| :--------- | :---------------------------------------------------------------------------------------------------------- |
| Objective  | Features in the target repositories (each item names its `repo`)                                            |
| Epic       | Features                                                                                                    |
| Feature    | PBIs (`feat: …`, `fix: …`)                                                                                  |
| PBI or Bug | nothing when it fits one session (use `refine <nr>`); too big (size L): sibling PBIs under the same Feature |

There is no Task level. A Feature is broken down PBI by PBI, and `[Task]` issues of older plans are only read, never created. One item is one fresh session.

## Sizes and blockers

Every item has a size (S, M or L) and `blocked_by`, a list of other plan ids or existing issue numbers. The blockers form a graph without cycles; `github-issue` turns them into native blocked-by links. An L item is split into sibling PBIs. `/deliver` works the items in blocker order.

## Example: `Plan issue #42.`

```text
Plan issue #42.
```

`planner` reads the issue and all its children, explores the code and returns a plan like this (shortened):

| id  | title                        | size | blocked_by |
| :-- | :--------------------------- | :--- | :--------- |
| p1  | feat: export schema          | S    |            |
| p2  | feat: export command         | M    | p1         |
| p3  | feat: export progress output | S    | p2         |

Open product, scope, risk and lasting architecture choices are not guessed. They come back as questions, and facts the repository can answer are never asked.

## Architecture and tests

The plan of a Feature has a short `## Architecture`: where the rules live, their boundaries to the database, network, clock and UI, the allowed dependencies, and the few flows that get an integration test. It is written into the Feature when you approve the plan. A choice that lasts, such as a new boundary or a new framework, comes back as a question.

Each PBI says which behavior its unit tests cover and what, if anything, only an integration test can show:

```text
Tests: <seam>: <behavior its unit tests cover>; integration: <flow>, <what only it can show>
Tests: <seam>: <behavior its unit tests cover>; no integration test
```

## The grilling rounds

`grill-me` asks all independent questions of a round at once, each with its options, the recommended option first and a short reason:

```text
q1  Which export format does the command write?
    1. JSON (recommended)  2. CSV  3. Both
    Why: JSON keeps nested data; CSV is a later PBI if needed.
```

Your answers can remove questions or add new ones, which start the next round. The rounds end when nothing is open. A question that blocks something may be deferred: the affected issue then gets the label `needs-decision` and an "Owner decision required" block.

## Approval and creation

`planner` shows the items (id, title, size, `blocked_by`) and your answers. You approve granularity, blockers and which items to create, also when there were no questions. Nothing is created before. Then `github-issue` creates the issues with native sub-issue and blocked-by links. Each issue gets the answers that concern it under `## Decisions`, one line each: `<question> — <answer>`.

## Sharpen an existing issue: `refine 42`

```text
refine 42
```

`planner` checks the issue against the readiness list of its level and collects only the gaps. `grill-me` asks them, then the issue body is updated: the answers go under `## Decisions` and the criteria are sharpened.

```markdown
## Decisions

- Which export format does the command write? — JSON
- Is an existing file overwritten? — No, fail with a clear error
```

A planned PBI that adds code (size M, or size S with a new file or type) says where the code belongs:

```text
Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>
```

The planner looks at the files of `Touches:` first; when one is the wrong place or above a limit the repository states, it names a new file or plans a small refactoring before the PBI. `refine` proposes a missing line from the code and shows it in the summary you accept. For `refine --check` a missing line is a gap at size M and a hint at size S; an issue you already accepted stays ready.

An Objective (`refine owner/repo#7`) is checked across its repositories: the outcome is stated, every affected repository has at least one child, the acceptance criteria are a checklist and the body holds no implementation details. Every child issue that pulls in a pin (`SOURCE.txt`, a tag in a dependency) needs a `Requires:` edge. The gaps go through `grill-me`; the answers land in the Objective body under `## Decisions`.

Labels ([issue model](../concepts/issue-model.md#labels)) follow the result: a ready issue loses `needs-refinement`; with an open decision it gets `needs-decision` and the question as a comment. A size L PBI gets a proposed split into sibling PBIs, created only after approval. `/deliver` skips issues labelled `needs-refinement`.

## Plan an Objective across repositories

An Objective ([issue model](../concepts/issue-model.md)) lives in the leading repository of its outcome. From another repository, name it with its repository:

```text
/planner GravionLabs/skills#3
```

Every item of the plan is a Feature with a `repo` (`owner/repo`, the same owner as the Objective) and optional `requires[]` entries such as `GravionLabs/ci@M004 rc`. After approval `github-issue` creates each Feature in its repository, links it as a sub-issue to the Objective, sets blocked-by links across repositories and writes one `Requires:` line per entry into the body. A Feature gets a milestone only when you name one of its repository; the Objective never gets one.

## Chart a decision map first

Chart a map when the effort does not fit one planning session and the way to the goal is not clear yet. Otherwise `planner <nr>` with its grilling rounds is cheaper.

```text
planner chart 42
```

`chart` settles the Destination with you, then collects the open decisions across the whole effort and writes them into the body of the Objective or Epic :

- `## Destination`: what is true or decided when the map is cleared.
- `## Decisions so far`: one line per closed decision.
- `## Not yet specified`: the fog, questions that cannot be stated sharply yet.
- `## Out of scope`: work ruled beyond the Destination.

Every question that can be stated precisely becomes a decision PBI, a child of the map with exactly one type label ([labels](../concepts/issue-model.md#labels)):

| Label                | Resolved by                                          |
| :------------------- | :--------------------------------------------------- |
| `decision:research`  | the agent alone, from sources outside the repository |
| `decision:prototype` | you, through `prototype`                             |
| `decision:grilling`  | you, through `grill-me` (the default)                |
| `decision:task`      | whoever can do the manual work                       |

`planner work 42` resolves one decision per session and records its answer, so the map shrinks. When the map has no open decision and no fog left, it is cleared, and `planner 42` plans it into Features as usual. `deliver` never starts a decision PBI: it is answered, not built.

Example: the Objective "Export reports" has the decision PBIs `[PBI] docs: decide export format` (`decision:grilling`) and `[PBI] docs: decide retention of old exports` (`decision:research`, blocked by the first). `planner work 42` answers the format first; once both are answered, `planner 42` plans the Features.

Do not confuse a decision PBI of a map with one from `governance` (`docs: ADR <topic>`, see below). That one is an ADR decision that blocks an implementing PBI; a decision PBI of a map has a `decision:<type>` label and is a child of the Objective or Epic.

## Decision PBIs with governance

When `.agents/config.json` has `governance` ([ADRs and specs](../usage/governance.md)), an item that touches `adrPaths`, adds a service or an external dependency, needs an architecture choice that lasts, or reverses an accepted ADR gets its own decision PBI (`docs: ADR <topic>`, label `needs-decision`). The implementing item lists it in `blocked_by`. The ADR is written as Proposed; the owner accepts it.

A capability spec (a `Spec:` file with `## Requirements`) gets one criterion per behavior the item adds, changes or removes, in this form:

```markdown
- [ ] Scenario (added|changed|removed): Expiring reset link / Link used after it expired — WHEN the user opens the link THEN the page says that the link has expired
```

`changed` and `removed` name the requirement and the scenario as the spec file has them today; `added` names an existing requirement or a new one. Criteria that are not behavior (docs, refactoring) stay plain bullets. The format and the rules are in [governance](../usage/governance.md#capability-specs).

## Next

Deliver the planned PBIs with `/deliver 42` ([delivery](../delivery.md)) and see [work an issue by hand](work-an-issue-by-hand.md) for the session routine.
