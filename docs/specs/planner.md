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
