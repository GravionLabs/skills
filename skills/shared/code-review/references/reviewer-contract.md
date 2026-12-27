# Reviewer contract

How `code-review` behaves as the reviewer role when a runner (such as `deliver`) or a caller starts it. Interactive use is the same review; only the output differs.

## Input

- the diff under review (`git diff <base>...HEAD`)
- the acceptance criteria of the issue or PBI
- the deviations of `AGENTS.md` at `<base>` (`SKILL.md` step 2a)
- the role `review` (the default); `SKILL.md` step 3 passes it to `Get-Lessons.ps1 -Role`
- the `## Review rules` of the `<lang>-implementation` skills from `detect-techstack`
- the `## Review rules` of the `<lang>-test` skills from `detect-techstack`, applied to the test files of the diff; a skill without that section is skipped

## Blocking

A finding is **blocking** when it breaks an acceptance criterion or is a correctness or security defect or breaks a rule that a `## Review rules` section marks red, and in the two design cases of `references/design-findings.md`. Everything else is a note: style, naming, performance without a measured problem, API taste, refactors.

In a later round the input also holds the findings and the reviewed head of the round before (`design-findings.md` `## Scope`).

Security is part of every review: injection, unvalidated input, secrets in code or logs, broken authorization, unsafe deserialization, path traversal. A confirmed defect is blocking; a doubt goes into `notes`.

A missing test for changed behavior is blocking only when a criterion requires that behavior to be tested or the untested path is itself a correctness defect.

A test the diff adds or changes is judged by `references/test-antipatterns.md`: an entry of **Cannot fail on revert** is a broken test and blocking, an entry of **Low value** is a note.

## Result

Print one JSON object that validates against `schema/review.schema.json`, nothing else.

| Property   | Meaning                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `blocking` | findings that must be fixed before merge; empty when none                                        |
| `file`     | path relative to the repository root                                                             |
| `line`     | 1-based line in the new version of the file                                                      |
| `title`    | the defect in one line                                                                           |
| `why`      | which criterion or defect class it breaks, and the fix direction                                 |
| `rule`     | optional on a blocking item: `adr-missing` or `spec-drift`, from `references/governance.md`      |
| `evidence` | optional on a blocking item: the evidence level, see below; an old result without it stays valid |
| `notes`    | non-blocking observations, one string each                                                       |
| `spec`     | optional; the spec findings, see below; an old result without it stays valid                     |

## Evidence

Every new blocking item carries `evidence`: how strong the proof of the defect is. The ladder is the evidence ladder of pstack's `blast-radius` (MIT), from weakest to strongest:

| Level        | Meaning                                                           |
| ------------ | ----------------------------------------------------------------- |
| `stated`     | only claimed; no line, source or path shown                       |
| `cited`      | a real `file:line` or library source that shows the defect        |
| `reasoned`   | the failing path walked step by step from the input to the defect |
| `ran`        | a script or test called the real code and the defect showed       |
| `reproduced` | seen in the running app                                           |

A finding that is only `stated` is a **note**, never a blocking item. The schema accepts exactly these five values and an item without `evidence`. The interactive report prints the level (see `SKILL.md` `## Output`).

## Spec findings

`spec` holds one item per finding against the acceptance criteria (given criteria only):

| Property    | Meaning                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | `missing` (not or partly implemented), `unrequested` (behavior no criterion asks for), `wrong` (looks implemented, behaves differently) |
| `criterion` | the criterion quoted; for `unrequested` the nearest one, or `none`                                                                      |
| `file`      | path relative to the repository root                                                                                                    |
| `detail`    | what is missing, extra or wrong                                                                                                         |

A `missing` or `wrong` item is also a `blocking` item (or, without a location, `unmet`); an `unrequested` item is also a note. `spec` repeats them by axis, it does not replace them.

```json
{
  "blocking": [
    {
      "file": "src/parse.ts",
      "line": 42,
      "title": "Empty input throws instead of returning []",
      "why": "Criterion 2 requires [] for empty input; guard before the split."
    }
  ],
  "notes": ["`parseAll` could reuse `parse`"]
}
```

## Output form `findings`

On request (`form: findings`) print the result in the findings format of poimen instead (`{ version, sha, source, findings[] }`, schema `findings.schema.json` in the docs of GravionLabs/poimen), to stdout only: `code-review` stays read-only and the caller saves the file. The mapping lives in `pwsh scripts/ConvertTo-Findings.ps1 -Review <result.json> -Sha <reviewed commit>`: `blocking[]` keeps `file`, `line`, `title`, `why`, `rule` with severity `blocking`; `unmet[]` is `blocking` without location; `notes[]` is `note` without location.
