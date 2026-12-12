# Test signals

Two reasons of the review floor, computed from the diff of the reviewed commit against the merge base (`testSignalsOf`, `review-floor.mts`). Each raises the review to `strong` and names the files in the reviewer's brief.

| Signal        | When                                             | The reviewer checks                        |
| ------------- | ------------------------------------------------ | ------------------------------------------ |
| no test       | source files changed and no test file            | whether a test covers the changed behavior |
| late test fix | 3 or more fix rounds ran and a test file changed | whether a test was weakened to get green   |

- The fix rounds are those the limits gate counts as `fix` (also a red gate). The diff is the whole pull request: a test of the first session counts too.
- Test files: `deliver.testPaths` of the project config, else [test-paths.json](../test-paths.json). `dir/` is a directory at any depth, anything else a file name anywhere; `*` matches inside a name; case counts. It replaces the default, is read at the merge base, and an invalid list means `strong`.
- Source files: a code extension and no test file; not below `docs/` or `site/`, no `*.config.*`, no dot file.
