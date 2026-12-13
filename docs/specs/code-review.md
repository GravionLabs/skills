# Code review

## Purpose

`code-review` reviews a diff against acceptance criteria and language rules and reports blocking findings apart from notes. It never edits.

## Requirements

### Requirement: Blocking and notes

A finding is blocking only when it breaks a criterion or is a defect.

#### Scenario: Criterion broken or defect

- WHEN a diff breaks an acceptance criterion or has a correctness or security defect
- THEN the finding is blocking

#### Scenario: Code smell

- WHEN a non-test file of the diff shows a smell of the smell baseline
- THEN the finding is a note that starts with `possible`
- AND it is not blocking

#### Scenario: Behavior nobody asked for

- GIVEN acceptance criteria
- WHEN the diff adds behavior that no criterion asks for
- THEN it is reported as `unrequested` in the spec axis
- AND it is not blocking

#### Scenario: Unknown evidence level

- WHEN a blocking item of a review result names an evidence level outside the five of the reviewer contract
- THEN the result is rejected

### Requirement: Governance

With the `governance` key of `.agents/config.json` the review adds the ADR and spec rules.

#### Scenario: No governance key

- WHEN the governance matches are read in a repository without the key
- THEN they report `governance: false`

#### Scenario: Test files under a spec glob

- WHEN a diff changes test files or Markdown files under a spec glob
- THEN they do not count as changed source files of the spec

#### Scenario: ADR missing

- WHEN a diff changes a path that needs an ADR, adds none and the issue has no skip label
- THEN the finding is blocking with rule `adr-missing`

#### Scenario: Spec drift in require mode

- GIVEN `specMode: require`
- WHEN a diff changes code of a spec glob and not its spec
- THEN the finding is blocking with rule `spec-drift`

#### Scenario: Spec drift in warn mode

- GIVEN the default `specMode: warn`
- WHEN a diff changes code of a spec glob and not its spec
- THEN the finding is a note that names the spec file

#### Scenario: Spec drift declared unneeded

- WHEN the implementer notes say `no spec change needed: <spec>` for a drifted spec
- THEN the review reports a note with the reason and no blocking finding
