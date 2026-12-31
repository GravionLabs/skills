# Code review

## Purpose

`code-review` reviews a diff against acceptance criteria and language rules and reports blocking findings apart from notes. It never edits.

## Requirements

### Requirement: Blocking and notes

A finding is blocking only when it breaks a criterion, is a defect, breaks a 🔴 rule of a `## Review rules` section, breaks a stated limit or boundary, or adds a second responsibility.

#### Scenario: Criterion broken or defect

- WHEN a diff breaks an acceptance criterion or has a correctness or security defect
- THEN the finding is blocking

#### Scenario: Blocking review rule

- WHEN a diff breaks a 🔴 rule of a `## Review rules` section, a design rule included (an import cycle, a platform type in the domain)
- THEN the finding is blocking

#### Scenario: Code smell

- WHEN a non-test file of the diff shows a smell of the smell baseline
- THEN the finding is a note that starts with `possible`
- AND it is not blocking

#### Scenario: Real thing for a plain rule

- WHEN a new test needs a database, server or browser for a rule that values alone decide
- THEN the finding is a note that starts with `low-value test`
- AND it is not blocking

#### Scenario: Stated limit or boundary broken

- WHEN a diff breaks a limit or boundary that `AGENTS.md`, an ADR or the config of a check states at the base
- THEN the finding is blocking and names the rule

#### Scenario: Second responsibility added

- WHEN a diff adds a second responsibility to a file, type or function
- THEN the finding is blocking
- AND it names both responsibilities and the place where the new one belongs

#### Scenario: Other design point

- WHEN a design point of a diff is neither of the two cases and breaks no 🔴 rule of a `## Review rules` section, or the mix of responsibilities is arguable
- THEN the finding is a note

#### Scenario: Design problem the diff does not worsen

- WHEN code already mixes responsibilities or breaks a stated limit and the diff does not add to it
- THEN there is no design finding

#### Scenario: Later round

- GIVEN the findings and the head of the review round before
- WHEN a line of the first round is unchanged since that head
- THEN no new design finding is raised on it

#### Scenario: Behavior nobody asked for

- GIVEN acceptance criteria
- WHEN the diff adds behavior that no criterion asks for
- THEN it is reported as `unrequested` in the spec axis
- AND it is not blocking

#### Scenario: Unknown evidence level

- WHEN a blocking item of a review result names an evidence level outside the five of the reviewer contract
- THEN the result is rejected
