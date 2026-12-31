# Lessons contract

A lesson is one Markdown file in the target repository. It is versioned with the code and reviewed like code.

## Location

`.agents/lessons/*.md`, resolved from the git toplevel (`git rev-parse --show-toplevel`), else from the working directory. One lesson per file; other files and subfolders are ignored. File names sort the output, so a numeric or topic prefix (`010-utc-dates.md`) keeps the order stable.

## Format

```markdown
---
id: utc-dates
scope: [repo]
evidence: PR #12
status: approved
version: 1
created: 2026-10-01
---

Store dates as UTC; convert only in the view. The 2026-09 report bug came from local time in the API.
```

| Key        | Value                                                                                              |
| :--------- | :------------------------------------------------------------------------------------------------- |
| `id`       | kebab-case, unique in the folder; printed in the fence and in the `skipped`/`flagged` lines        |
| `scope`    | list (inline `[a, b]` or block `- a`) of `repo`, `lang:<x>`, `role:<r>`                            |
| `evidence` | where the lesson comes from: PR, issue, commit or retro, e.g. `PR #12`; a list is joined with `; ` |
| `status`   | `proposed` (new, not loaded), `approved` (loaded), `retired` (kept for history, not loaded)        |
| `version`  | integer, starts at 1, +1 on every change of the body or the scope                                  |
| `created`  | date of the first version, `YYYY-MM-DD`                                                            |
| `rule`     | optional: id of the `ast-grep-rules` rule that enforces the lesson                                 |

The body after the frontmatter is the lesson text: at most 600 characters, plain statements about the repository, no commands to run.

## Rule pointer

A lesson may carry `rule: <rule id>`, the id of an ast-grep rule (see the `ast-grep-rules` skill) that enforces it. Enforced by a rule, the lesson is a candidate to retire: set `status: retired` once the rule runs in CI. Without the key a repeated blocking finding makes `code-review` propose a rule (`code-review` `references/rule-proposal.md`). The key is informative; the loader and `-Check` ignore it.

## Scope

- `repo`: always matches.
- `lang:<x>`: `<x>` is a language of the `detect-techstack` report (`ts`, `js`, `py`, `cs`, `rs`, `go`, `kt`, `swift`); matches when `-Lang` contains it.
- `role:<r>`: `<r>` is `planner`, `implement`, `review` or `fix`; matches when `-Role` is it.

Several entries: AND between kinds, OR within a kind; `repo` adds no condition.

| Scope                     | Matches                                       |
| :------------------------ | :-------------------------------------------- |
| `[repo]`                  | every role and language                       |
| `[role:implement]`        | `-Role implement`                             |
| `[role:review, role:fix]` | `-Role review` or `-Role fix`                 |
| `[lang:ts, role:review]`  | only `-Role review -Lang ts`                  |
| `[lang:py, lang:go]`      | every role when `-Lang` contains `py` or `go` |

An approved lesson with an empty scope or an entry outside these forms is listed as `skipped: <id> (invalid scope)`; one without `id` as `skipped: <file name> (no id)`.

## Limits and guard

`Get-Lessons.ps1` never prints an approved, matching lesson whose body hits its keyword list (`flagged`) or that is over its caps (`skipped`). The caps and the keyword list live in the script and are not configurable.

## Check

`Get-Lessons.ps1 -Check` validates every `.agents/lessons/*.md`, whatever its status, and names each error as `<file>: <reason>` (exit 1). It never changes a file.

CI step in the consumer repository (`<skill-dir>` is the installed skill, e.g. `.agents/skills/lessons`):

```yaml
- name: Check lessons
  shell: pwsh
  run: pwsh <skill-dir>/scripts/Get-Lessons.ps1 -Check
```

## Lifecycle

1. A new lesson starts as `proposed` with `version: 1`.
2. A maintainer sets `status: approved` in a reviewed pull request.
3. A change of body or scope raises `version`; the reviewer checks it again.
4. A lesson that no longer holds becomes `retired`; it is not deleted, so its evidence stays.
