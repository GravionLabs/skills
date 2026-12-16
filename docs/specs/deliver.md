# Deliver loop

## Purpose

The deliver loop delivers ready issues one pull request each: a session implements, a review session judges, and the loop merges. What it cannot finish it leaves to a person.

## Requirements

### Requirement: Start

The loop starts only work that is accepted and free.

#### Scenario: Ready issue

- GIVEN an issue with a valid ready mark, no hold label, no open `blocked-by` and no unmet `Requires:`
- WHEN a session slot is free
- THEN a worker session starts for the issue

#### Scenario: Issues that touch the same file

- GIVEN two selected issues whose `Touches:` lines share a path
- WHEN the first of them runs
- THEN the second waits until the first merged or ended

#### Scenario: Issue without a valid ready mark

- WHEN the body of a selected issue was edited after its ready mark
- THEN the issue waits and no session starts

### Requirement: Review and merge

A pull request is merged only after a review approved its head commit.

#### Scenario: Review approves

- WHEN the review session of a pull request approves and every required status check of the base has passed on the approved commit
- THEN the loop merges the approved commit at that read

#### Scenario: Review approves, no required checks

- GIVEN the base has no required status checks, or one of them is missing on the approved commit
- WHEN the review session approves and the checks are green in two reads
- THEN the loop merges the approved commit

#### Scenario: Review asks for changes

- WHEN the review asks for changes
- THEN a worker session gets the verdict
- AND the pull request is merged only after a later approval

#### Scenario: Push after the review

- WHEN a commit is pushed to the pull request after its approval
- THEN the loop does not merge and reviews the new commit

#### Scenario: Protected path changed

- WHEN the pull request of an issue changes a path below `.github/`
- THEN the loop handles it like any other pull request

### Requirement: Hand-over

An issue the loop cannot finish is left to a person.

#### Scenario: Budget used

- GIVEN five worker sessions for an issue in this run
- WHEN another one would be needed
- THEN it is not started
- AND the issue gets the label `agent:handover` and a comment with the reason

#### Scenario: Restart

- GIVEN an issue with an open pull request
- WHEN a new run selects the issue
- THEN the loop continues that pull request and reads nothing of the earlier run
