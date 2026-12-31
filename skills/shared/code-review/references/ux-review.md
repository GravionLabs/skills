# UX review of a UI diff

## Rubric

Take the rubric that `ui-styleguide` `references/audit.md` `## Rubric` names: the first that exists of the project guide, the base guide of its `Extends:` line and the template of that skill. An `Extends:` path that does not exist is the note `base guide not found: <path>`.

None exists (`ui-styleguide` is not installed): the review behaves as before, without a note and without UX findings.

## Output

Walk the changed screens with the questions of the rubric. Put the result under `## Notes`, under the headings of the rubric in its order. "None" under a heading with nothing to report. In the JSON result of `reviewer-contract.md` the same text goes into `notes`.

## Severity

A deviation from `docs/STYLEGUIDE.md`, or from its base guide unless `## Deviations` lists it, is a note. It is blocking only when an acceptance criterion names it. A UX finding without such a criterion never makes the review blocking. A caller that names its own severity for rule violations replaces this section.
