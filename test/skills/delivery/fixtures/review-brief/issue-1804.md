# #1804 [PBI] perf(deliver): a review of the loop reads no skill files and a conflict rework gets a short review

Parent Feature: #1806
Blocked by: #1774
Found by: #1787

## Overview

A review of the new loop costs about 40 % more than one of the old loop, and a conflict rework gets a second full review. Reviews are two thirds of the cost of a run. Make them cheaper without losing findings: no skill files to read, a short review after a conflict rework, and the first review on the tier of the issue.

## Current behavior

- The review brief (`review` in `loop/issue.mts`, built by `skillBrief` of `skill-path.mts`) names the skills `deliver-review`, `code-review`, `implementation` and `lessons` by path. The reviewer reads `deliver-review/SKILL.md`, `code-review/SKILL.md` and `deliver/references/json-results.md` with the Read tool before it looks at the diff: 11 tool calls for issue #3 against 3 in the old loop (`runs/loop-1`, `runs/old-1` of the comparison).
- After a conflict worker (`WorkCause` `conflict`) the pull request gets a full review on `strong` again, also when merging the base changed no line of the approved diff.
- Every review runs on `strong` (`run.model('review', 'strong')` in `review` of `loop/issue.mts`), also the first review of a small issue of tier `fast`.

## Desired behavior

- The review brief is short and built by the loop: the issue's criteria, the pull request's diff and a short checklist; the result format is enforced by the JSON schema. The reviewer reads no SKILL.md or reference before it reviews.
- A review after a conflict rework whose new head differs from the approved head only by the merge of the base, with no line of the approved diff changed, checks only that merge and may approve it.
- The first review of an issue runs on the tier of the issue (`run.tier`), as the first worker sessions do (`ISSUE_TIER_SESSIONS`); every later review runs on `strong`. An issue of tier `strong`, or whose `## Risk` says `Level: high.`, is reviewed on `strong` from the first review.

## Measured (#1787, 3 runs per way, same six issues, Opus reviewer, Sonnet worker)

|                           |      old loop      |      new loop       |
| :------------------------ | :----------------: | :-----------------: |
| cost per run (API prices) |       $2.13        |        $3.61        |
| reviews per run           |         7          |          8          |
| cost per review           | ~$0.21 (3–5 turns) | ~$0.30 (7–10 turns) |

The review quality was the same on all ways: every run met the easy-to-miss criterion of issue #5.

## Acceptance criteria

- [ ] A review session of the loop makes no Read of a `SKILL.md` or of a file under `references/`: the brief names no skill path for reading.
- [ ] The loop builds the brief from what it already has: the issue's acceptance criteria and out of scope, the Feature's scope, the diff of the pull request against the base (with its file list; a diff over a size limit is cut and says so) and a short review checklist. It embeds no text of a `SKILL.md` or reference; without the diff it stays under 6,000 characters. The result format comes from the JSON schema of the session. A test of the brief asserts this.
- [ ] A review after a conflict rework whose approved diff is unchanged (`git range-diff` or a compare of the diff of the old and the new head against their bases) gets a short brief: only the merge commit; any change to the approved diff gets the full review as today.
- [ ] The first review runs on the model of the issue's tier for role `review` (`resolve-model.mts review --tier <tier>`), reviews 2 and later on `strong`; tier `strong` or `Level: high.` in the issue's `## Risk` gives `strong` from the first review. Tested in `deliver-issue.test.ts` with a fake model resolver.
- [ ] `scripts/Invoke-ReviewerEvals.ps1 -Tier fast,strong` on `evals/deliver-review` finds with `fast` every defect `strong` finds and blocks no clean case; the result is named in the pull request. If `fast` misses a defect, the first review stays on `strong` and the pull request says why.
- [ ] A measured run with `scripts/run-one` of `GravionLabs/compare` on a fresh copy costs at most $3.30 (`cost.json`), with all six issues merged, the same fix rounds and the criterion of issue #5 met.

## Out of scope

- The merge timing (#1805).

Touches: skills/delivery/deliver/scripts/loop/issue.mts, skills/delivery/deliver/scripts/skill-path.mts, skills/delivery/deliver-review/, test/skills/delivery/
Tests: `test/skills/delivery/deliver-issue.test.ts` (review brief and the review after a conflict, through the `Run` of `loop/issue.mts`)
Tier: standard — size M, the review brief, the short review and the review model
Size: M

## Risk

A brief built differently can drop a review rule, a short review after a conflict can miss a bad merge, and a first review on Sonnet that approves is the last check before the merge: a defect merges unseen. The reviewer evals and the measured run guard it. Level: medium.

## Decisions

- Parent — a new Feature #1806 for the cost and the speed of the loop.
- Order — after #1774, which changes `deliver-review` (structured result only).
- Review model — the first review on the tier of the issue, from the second review always `strong`; tier `strong` or risk `high` always `strong` (owner, 2026-12-16).
- Brief and cost target — after the measured run `loop-4` ($3.82; a brief with ~31k characters of rule text saved nothing): the loop gives criteria and diff in a short brief instead of embedding rule texts; target of this PBI at most $3.30, the $2.50 of #1806 is measured after #1805 (owner, 2026-12-16).
