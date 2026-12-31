# Reviewer contract

The result of `code-review` as JSON, for a caller that asks for it. The review is the same as in interactive use; only the output differs.

## Input

- the diff under review (`git diff <base>...HEAD`)
- the acceptance criteria of the issue or PBI

## Blocking

The rules are those of `SKILL.md` `## Blocking`; a doubt goes into `notes`. A missing test for changed behavior is blocking only when a criterion requires that behavior to be tested or the untested path is itself a correctness defect.

In a later round the input also holds the findings and the reviewed head of the round before (`design-findings.md` `## Scope`).

## Result

Print one JSON object that validates against `schema/review.schema.json`, nothing else. The schema describes each property.

## Evidence

Every blocking item carries `evidence`: how strong the proof of the defect is, from weakest to strongest:

| Level        | Meaning                                                           |
| ------------ | ----------------------------------------------------------------- |
| `stated`     | only claimed; no line, source or path shown                       |
| `cited`      | a real `file:line` or library source that shows the defect        |
| `reasoned`   | the failing path walked step by step from the input to the defect |
| `ran`        | a script or test called the real code and the defect showed       |
| `reproduced` | seen in the running app                                           |

A finding that is only `stated` is a **note**, never a blocking item. The interactive report prints the level (see `SKILL.md` `## Output`).

## Spec findings

`spec` holds one item per finding of `SKILL.md` `## Spec` (given criteria only). A `missing` or `wrong` item is also a `blocking` item; an `unrequested` item is also a note. `spec` repeats them by axis, it does not replace them.

```json
{
  "blocking": [
    {
      "file": "src/parse.ts",
      "line": 42,
      "title": "Empty input throws instead of returning []",
      "why": "Criterion 2 requires [] for empty input; guard before the split.",
      "evidence": "reasoned"
    }
  ],
  "notes": ["`parseAll` could reuse `parse`"]
}
```

## Output form `findings`

On request (`form: findings`) print the result in the findings format of poimen instead (schema `findings.schema.json` in the docs of GravionLabs/poimen), to stdout only: `code-review` stays read-only and the caller saves the file. `pwsh scripts/ConvertTo-Findings.ps1 -Review <result.json> -Sha <reviewed commit>` does the mapping.
