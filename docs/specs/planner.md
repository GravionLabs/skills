# Planner

## Purpose

`planner` plans an issue one level down into items with blockers and sizes and checks whether an issue is ready. It never edits source.

## Requirements

### Requirement: Protected paths

The plan check names every protected file of an item and keeps a workflow change on its own.

#### Scenario: Protected file not named in the Technical Notes

- WHEN the check runs on an item that changes a protected file its Technical Notes do not name
- THEN the check exits 1 and reports the file
- AND no label is asked for

#### Scenario: Protected file named in the Technical Notes

- WHEN the check runs on an item whose Technical Notes name its protected file
- THEN the check exits 0 and reports the hit
- AND the item needs no label

#### Scenario: Workflow change mixed with other files

- WHEN the check runs on an item that changes a file under `.github/workflows/` together with other files
- THEN the check exits 1 and asks for a PBI of its own for the workflow change

### Requirement: Output level

The type of the input decides what the plan holds.

#### Scenario: Objective input

- WHEN `planner` plans an Objective
- THEN the items are Features, each naming its target repository
- AND open decisions such as which repository or order go to `grill-me`

#### Scenario: PBI or Bug input

- WHEN `planner` plans a PBI or Bug
- THEN the plan has no items when the issue fits one session and points to `refine`
- AND an issue that is too big is split into sibling PBIs under the same Feature

#### Scenario: Description only input

- WHEN `planner` plans a description without an issue
- THEN the items are internal steps and no issues are created

### Requirement: Plan format

A plan that breaks the plan schema is rejected.

#### Scenario: Plan of level task

- WHEN a plan has the level `task`
- THEN the plan is rejected

#### Scenario: Item with a model instead of a tier

- WHEN a plan item lacks `tier` or names a `model`
- THEN the plan is rejected

### Requirement: Architecture of a Feature

The plan of a Feature decides the architecture before the code is written, and testability is one of its criteria.

#### Scenario: Feature with new code

- WHEN `planner` plans a Feature that adds code
- THEN the plan has a short `## Architecture`: where the rules live, their boundaries to the database, network, clock and UI, the allowed dependencies, and the few flows that get an integration test
- AND the section is written into the Feature when the plan is approved

#### Scenario: Nothing to choose

- WHEN a Feature needs no new code or leaves no choice to make
- THEN its `## Architecture` is one sentence

#### Scenario: Choice that lasts

- WHEN the architecture needs a new boundary, pattern, dependency or framework that no ADR or `AGENTS.md` has decided
- THEN the choice is a question with options and a recommendation whose reason names testability
- AND in a repository with `governance` it becomes a decision PBI

### Requirement: Tests of an item

A planned item says which behavior its unit tests cover and what only an integration test can show.

#### Scenario: Seam of a rule

- WHEN an item adds or changes a plain rule and the existing tests of the repository need a database, server or browser
- THEN the plan names the function or type that decides as the seam, not the existing one

#### Scenario: Existing seam without I/O

- WHEN an existing seam shows the behavior without a database, server or browser
- THEN the plan recommends it

#### Scenario: Tests line

- WHEN `planner` plans an item that adds code
- THEN its `Tests:` line names the unit tests first, then each integration test with what only it can show, or `no integration test`

#### Scenario: Older issue

- WHEN an issue has only `Tests: <seam>`
- THEN the line stays valid

### Requirement: Design line

A planned PBI that adds code says where the code belongs, what decides without I/O and which boundary holds.

#### Scenario: PBI that adds code

- WHEN `planner` plans a PBI of size M, or of size S that adds a file or a type
- THEN its body has `Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>` in one or two sentences
- AND `Touches:` names the planned new files

#### Scenario: Documents or configuration only

- WHEN a PBI changes documents or configuration only
- THEN it needs no `Design:` line

#### Scenario: Wrong place or file above the limit

- WHEN a file in `Touches:` is the wrong place for the new code or is above the limit its repository states
- THEN the plan names a new file, or plans a small refactoring first as a blocker

#### Scenario: Rule inside I/O code

- WHEN the rule an item changes sits in I/O code today
- THEN the plan has a small `refactor:` item before it that takes the rule out, only for the code the item touches

#### Scenario: Refine of an issue without the line

- WHEN `refine` checks a PBI that adds code and has no `Design:` line
- THEN it proposes the line from the code and shows it in the summary the owner accepts
- AND an issue with a valid ready mark keeps its body and stays ready

#### Scenario: Readiness check without the line

- WHEN `refine --check` checks such a PBI or Bug of size M
- THEN it reports a gap and the issue is not ready
- AND at size S, or with a valid ready mark, it reports a hint and the issue stays ready

### Requirement: Ready mark

`ready` holds the owner's acceptance of the issue body as it stands.

#### Scenario: Body edited after the mark

- GIVEN an issue with the ready mark
- WHEN its body is edited and the mark is verified
- THEN the verification fails and says that the body was edited

#### Scenario: Mark set twice

- GIVEN an issue with the ready mark and an unchanged body
- WHEN the mark is set again
- THEN the issue still has one marker comment

#### Scenario: Refine without an answer

- WHEN `refine` runs non-interactively
- THEN the ready summary is returned as one question
- AND no label and no marker are written
