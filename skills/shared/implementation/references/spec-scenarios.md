# Capability specs and scenarios

A capability spec describes the current behavior of one capability as requirements with WHEN/THEN scenarios. Loaded via `specs.md`; skeleton: `../templates/capability-spec.md`.

## Layout

- File `<specDir>/<capability>.md`: kebab-case name, one capability per file.
- Title `# <Capability>`.
- `## Purpose`: two or three sentences.
- `## Requirements`: the requirements of the capability.

Each requirement is `### Requirement: <name>` with one sentence of behavior, followed by one or more `#### Scenario: <name>` blocks.

## Scenario

A scenario is a list, in this order:

- optional `- GIVEN <state>`
- exactly one `- WHEN <trigger>`
- at least one `- THEN <observable outcome>`
- optional `- AND <more outcome>` lines

One scenario per testable behavior. Scenario names are unique within a spec file.

## Rules of a change

- A behavior change adds, changes or removes the scenarios in the same commit as the code.
- Every scenario has at least one test that exercises it.
- A spec describes current behavior only: no plans, no history.

## Example

```markdown
# Password reset

## Purpose

Users who lost their password set a new one themselves. The reset is bound to the email address of the account.

## Requirements

### Requirement: Expiring reset link

A reset link sets a new password only within 30 minutes of the request.

#### Scenario: Link used after it expired

- GIVEN a reset link requested 31 minutes ago
- WHEN the user opens the link
- THEN the page says that the link has expired
- AND the password stays unchanged
```
