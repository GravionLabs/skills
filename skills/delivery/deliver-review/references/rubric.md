# Rubric

Read on a diff with UI files in a repository with `docs/STYLEGUIDE.md` (step 3 of `SKILL.md`).

Apply its review rubric, the first of `docs/styleguide/ux-review-rubric.md`, the base guide's rubric of an `Extends:` line (`code-review` `references/ux-review.md`), a review rubric section of `docs/STYLEGUIDE.md`. A rule of the rubric or the guide that the diff violates is a blocking finding that quotes the rule and names its file; here this replaces the severity of `ux-review.md`. A rule listed under `## Deviations`, or a finding without a rule to quote, is no violation (a note). No rubric found: a note. Without a UI file or without `docs/STYLEGUIDE.md` there are no rubric findings.

One pass: check every changed UI file against every rule of the rubric, the guide and the deep-dive files it names, before you write the verdict. Every violation you see is a finding of this review; never keep one back as a note, the next round is not there to find it.

## Previous round

With `--previous` (step 3 of `SKILL.md` says what is read of it):

A rubric violation stays a blocking finding when its lines changed since that commit (`git diff <head>..HEAD`) or when a finding of the file names the same rule in the same file. Every other rubric violation is a note under `### Rubric, not in this round`, with its rule and file.
