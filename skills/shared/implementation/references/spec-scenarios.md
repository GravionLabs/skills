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

## Script

From the project root: `pwsh <skill-dir>/scripts/Get-SpecScenarios.ps1 [-Path <file or folder>...] [-Base <ref>] [-Head <ref>]`. It lists and validates the scenarios; do not parse the Markdown by eye.

Without `-Path` it reads `governance.specDir`. Any format error: exit 1, the JSON is still printed. `-Base <ref>` adds `change` to every scenario and lists `removed[]`; a renamed file counts as removed and added.

## Rules of a change

- A behavior change adds, changes or removes the scenarios in the same commit as the code.
- Every scenario has at least one test that exercises it.
- A spec describes current behavior only: no plans, no history.
