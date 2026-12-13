# Converge the code on the spec scenarios

Loaded when `.agents/config.json` has `governance.specMap`: after the change is committed, before the pull request, and in a fix round again before its push. It checks the issue's spec delta only; other scenarios of a spec are left alone.

## Scope

- Every acceptance criterion that starts with `Scenario (added|changed|removed):`.
- Every scenario that `pwsh <implementation-dir>/scripts/Get-SpecScenarios.ps1 -Base origin/<base>` reports as `added` or `changed` (`scenarios[].change`) or lists in `removed[]`. Format: `implementation`, `references/spec-scenarios.md`.

An issue without scenario criteria: only run the script with `-Path <spec files the branch changed> -Base origin/<base>` (none changed: no run), a non-zero exit is a gap (`## Gaps`, `## Rounds`). The checks are skipped and the pull request gets the notes only, no `converged:` line.

## Checks

Three per scenario in scope:

1. The spec file states it as the criterion says; `removed`: it is gone from the spec file.
2. Code implements it (`removed`: the code no longer does it).
3. At least one test exercises it and is green. Name the test by file and test name (`removed`: no test still expects the old behavior).

## Gaps

A failed check is a gap, and so is an error of the script. Each gap becomes a task of this session: write the scenario into the spec, write the missing test, or fix the code. Then run the verify commands again, commit, push and repeat the step.

A spec change of the branch that no criterion asks for is never fixed silently: remove it or, when the criteria imply it, list it in your output before the result line.

## Rounds

Converged: no gap is left and the script exits 0. At most three rounds. End as `SKILL.md` `## Rules` say for an unclear criterion (comment on the issue, label `needs-decision`, `result: needs-decision`, no pull request) when:

- a gap remains after the third round,
- a scenario criterion contradicts the spec,
- a gap needs work outside the issue's criteria.

## Pull request lines

These are the `spec_notes` of `github-pull-request`, plain lines under `## Spec` of the body:

- every `no spec change needed: <spec file> — <reason>` line of the implementer notes
- one `converged: <spec file> — <n> scenarios, each with a test` per spec file of the delta (a `removed` scenario is not counted)
