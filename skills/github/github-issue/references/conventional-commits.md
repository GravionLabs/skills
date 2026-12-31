# Conventional Commits

Always use conventional commit format.

## Format

```
<type>[(<scope>)]: <description>
```

## Branch Naming

`<type>/<issue-nr>-<slug>` — `<type>` is the conventional-commit type of the issue title after stripping the level prefix `^\[(Epic|Feature|PBI|Bug)\] ` (case-insensitive) and the legacy `Epic: ` / `Feature: ` (`feat`, `fix`, `docs`, `refactor`, `chore`, …). Epics and Features have no commit type in their title: use `feat`. A batch over several epics: `feat/epics-<nrs>-<slug>`.

Examples: `[Bug] fix: x` → `fix/<nr>-x`, `[PBI] feat(github): y` → `feat/<nr>-y`, `feat/42-add-pr-skill`, `fix/43-pr-title`, `chore/44-update-deps`.

## Issue footer

A commit for a PBI or Bug ends with `Refs #<nr>`, not `Closes`: a PR into `release/next` (or `release/x.y`) would not fire `Closes` there; the PR carries `Closes #<nr>`. Subject keeps `(#<nr>)`; the footer is its own last line, matched by `git log -E --grep "^Refs #<nr>$"`.
