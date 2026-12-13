# Deliver loop

## Purpose

The deliver loop delivers issues one pull request each: a session implements, a review session judges, and the loop merges. It hands to a person what it must not merge itself.

## Requirements

### Requirement: Base check

The loop checks the base branch before it starts an issue.

#### Scenario: Green base

- WHEN the base branch is green
- THEN the issue starts without a rerun

#### Scenario: Base red once

- GIVEN a red base branch
- WHEN the rerun of its checks is green
- THEN the loop goes on and files no Bug

#### Scenario: Base stays red

- GIVEN a red base branch
- WHEN it is still red after the rerun
- THEN one Bug is filed and delivered before the issue

#### Scenario: Base red after the repair

- GIVEN a Bug of a red base that was delivered
- WHEN the base branch is still red
- THEN the run ends blocked with exit 2
- AND the issue is not started

### Requirement: Review and merge

A pull request is merged only after a review approved its head commit.

#### Scenario: Review approves

- WHEN the review session of a pull request returns `approve`
- THEN the loop merges the pull request

#### Scenario: Review asks for changes

- WHEN the review returns `changes`
- THEN a fix round gets the findings as review file
- AND the pull request is merged after the next `approve`

#### Scenario: Changes remain after four fix rounds

- GIVEN four fix rounds on a pull request
- WHEN the review still asks for changes
- THEN the issue is set aside as `needs-decision` and nothing is merged

#### Scenario: Push after the review

- WHEN a commit is pushed to the pull request after its review
- THEN the loop does not merge and hands the pull request over

### Requirement: Hand-over and set aside

An issue the loop cannot finish is left to a person.

#### Scenario: Protected path changed

- WHEN the pull request of an issue changes a protected path
- THEN the loop does not merge it and asks a person to merge it
- AND the run exits 3

#### Scenario: Session without a pull request

- WHEN a session ends without a pull request
- THEN the issue is set aside with that reason

#### Scenario: Pull request already merged

- GIVEN an issue whose pull request is already merged
- WHEN the loop reaches the issue
- THEN no session starts and the issue counts as merged

### Requirement: Required checks

The loop does not merge into an unguarded base by default.

#### Scenario: Base without required checks

- GIVEN a base branch that requires no checks
- WHEN the loop starts without `--allow-no-required-checks`
- THEN it exits 3 and starts no session
