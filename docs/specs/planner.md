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

### Requirement: Design line

A planned PBI that adds code says where the code belongs and which boundary holds.

#### Scenario: PBI that adds code

- WHEN `planner` plans a PBI of size M, or of size S that adds a file or a type
- THEN its body has `Design: <where the new code lives and why>; <boundary that holds>` in one or two sentences
- AND `Touches:` names the planned new files

#### Scenario: Documents or configuration only

- WHEN a PBI changes documents or configuration only
- THEN it needs no `Design:` line

#### Scenario: Wrong place or file above the limit

- WHEN a file in `Touches:` is the wrong place for the new code or is above the limit its repository states
- THEN the plan names a new file, or plans a small refactoring first as a blocker

#### Scenario: Refine of an issue without the line

- WHEN `refine` checks a PBI that adds code and has no `Design:` line
- THEN it adds the line from the code without a question
- AND it leaves a body with a valid ready mark unchanged when nobody can answer

#### Scenario: Readiness check without the line

- WHEN `refine --check` checks such a PBI
- THEN it reports a hint, not a gap, and the issue stays ready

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
