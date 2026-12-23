# ADR 0029: A small deliver loop: three states, one budget, GitHub as the only state

- Status: Proposed; amended by [ADR 0032](0032-partition-may-deliver-a-repository-and-its-store-is-the-state-there.md) once that is accepted: for a repository partition delivers, its store is the state
- Date: 2026-12-15
- Issues: #1767 (Feature #1766)
- Supersedes: [ADR 0017](0017-one-stage-label-two-limits-and-four-classes-of-ends.md), [ADR 0018](0018-the-risk-level-is-read-from-the-pull-request.md), [ADR 0020](0020-a-pbi-carries-an-expected-risk-that-is-the-floor-of-its-pull-request.md), [ADR 0025](0025-the-bug-of-a-red-base-is-delivered-without-a-ready-mark.md), [ADR 0026](0026-a-repository-may-let-the-loop-merge-protected-paths-and-workflow-changes.md), [ADR 0027](0027-fix-round-cap-and-fast-tier.md)
- Supersedes in part: [ADR 0009](0009-deliver-loop-runs-role-sessions-and-keeps-the-stage-in-labels.md), [ADR 0011](0011-objective-runs-in-three-layers-loop-code-deliver-triage-poimen-as-host.md), [ADR 0012](0012-delivery-runs-as-host-neutral-workflow-skills-next-to-the-loop-with-gates-in-scripts.md), [ADR 0013](0013-a-resume-never-merges-on-a-review-mark-workers-share-the-executors-login.md), [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md), [ADR 0023](0023-deliver-loop-is-the-one-executor-and-deliver-lead-is-removed.md); the parts are named in each Status
- Builds on: [ADR 0005](0005-the-deliver-loop-runs-as-typescript-on-node-behind-a-host-interface.md), [ADR 0016](0016-a-deliver-lead-start-reads-the-tracker-not-the-events-of-an-earlier-run.md), [ADR 0028](0028-the-deliver-app-gets-the-workflows-permission.md)

## Context

The rules of `deliver-loop` are spread over ADR 0009, 0011 to 0013, 0016 to 0018, 0020 to 0023 and 0025 to 0028. Each rule is justified on its own, but they interlock: four limits, four classes of ends, five path lists, a risk level with a floor of its own. The loop has about 19,600 lines of scripts and 26 flags.

The agent-events of the owner's machine, 2026-11-28 to 2026-12-15, show how little of it decides anything (Feature #1766):

| Finding                                                                                           | Consequence                                           |
| :------------------------------------------------------------------------------------------------ | :---------------------------------------------------- |
| 701 merged issue runs: 431 needed 1 worker session, 186 two, 60 three, 15 four, 9 five, none more | one budget of 5                                       |
| `deliver.mergeProtected` is on in 12 of 14 repositories                                           | the guard, its path lists and its manifest parsers go |
| 46 of 46 triage answers were `needs-owner`                                                        | triage goes                                           |
| 0 of 2,389 worker sessions ran on Copilot                                                         | one harness in the first version, behind one seam     |
| 11 of 78 check reruns saved a fix round                                                           | the rerun goes                                        |
| the gate before the review was red in 2 of 129 runs                                               | it goes; the worker and CI already check              |
| 402 of 1,397 review verdicts asked for changes                                                    | the review stays                                      |

## Decision

The loop is written new and small. It replaces the loop in `skills/delivery/deliver/scripts/`, which is deleted. This ADR states the whole process: a reader needs no earlier record to know what the loop does.

**States.** `ready -> working -> reviewing -> merging -> merged`, and from every state `needs you`. `working`, `reviewing` and `merging` are the three active states.

| Transition           | Condition                                                                                                    |
| :------------------- | :----------------------------------------------------------------------------------------------------------- |
| ready -> working     | a valid ready mark, no open blocker, a free slot                                                             |
| working -> reviewing | the pull request is open                                                                                     |
| reviewing -> working | the review asks for changes                                                                                  |
| reviewing -> merging | approved, for exactly the reviewed commit                                                                    |
| merging -> working   | a check is red, or the branch conflicts with the base                                                        |
| merging -> reviewing | a new commit after the approval                                                                              |
| any -> needs you     | the budget is used, a question of the worker, a check that is red on the base too, checks that do not finish |

**One budget.** An issue gets at most 5 worker sessions per run, whatever starts them: the first implementation, a fix round after a review, a red check, a conflict with the base, a session that ended without a result. Reviews are not counted. The sixth session is never started: the issue goes to `needs you`.

**GitHub is the only state.** A start or a restart reads the issue and its pull request, never the events or the run folder of an earlier run. The events are a report, not a store.

**One end without a merge.** `needs you` is the label `agent:handover` and one comment on the issue with the reason. There are no classes of ends.

**Every review runs on the strong tier**, whatever the issue or the pull request says about its risk.

**The harness seam.** One module knows the harness that runs worker and review sessions. Claude Code is the first. Another harness is one more file that passes the same contract tests.

**The command line.** `deliver-loop <issue|feature|milestone>... [--base <branch>] [--watch] [--dry-run]`. One loop runs per repository; `--watch` keeps it running for new ready work.

**What stays as it is today.**

- `ready` is the acceptance (ADR 0022): only the owner sets it, and it accepts the scope, decisions and risks of the issue.
- No mark on GitHub authorizes a merge (ADR 0013): a label or a comment of the loop's login can be written by a worker too. The loop merges only the commit its own review approved in this run; a restart reviews again.
- A `Requires:` line and an open `blocked-by` link hold an issue: it stays in `ready` until they are met.
- From its fourth worker session on, an issue runs on the strong tier.

**What is removed.**

- The merge guard, its protected-path lists and the manifest parsers, and with them `deliver.mergeProtected`.
- The risk level as a gate: the risk floor of the issue, `deliver.mergeRisk`, the review tier by risk (`models.reviewByRisk`) and the fast tier for the review.
- The limits other than the budget: the fix-round cap, the one second try per step, and the four classes of ends.
- Triage (`deliver-triage`).
- The rerun of a red check and the gate before the review.
- The repair of a red base: the loop no longer files and delivers its Bug; a check red on the base too is a `needs you`.
- The resume from the events of an earlier run and the round record of a verdict in the events.
- The Objective run over several repositories: one loop with `--watch` per repository replaces it.
- The retro and the release pull request at the end of a run: `/retro` is started by hand, the release pull request comes from the `release-branch.yml` workflow.
- Every flag but `--base`, `--watch` and `--dry-run`.

**Out of scope:** a second harness and Windows, the merge queue (#1634).

## Consequences

- The process fits in one table and one budget. A person reads why an issue stopped from one label and one comment.
- A restart on another machine or after a crash goes on from GitHub alone; no run folder has to survive.
- Every review costs a strong-tier session, also for low-risk work that used the fast tier before.
- **Loss: no stop at protected paths.** The loop merges a change of `package.json`, `.agents/` or `.github/` like any other. A repository that wants a person there uses CODEOWNERS; the admin bypass stays open (ADR 0028).
- **Loss: no repair of a red base.** A red base is reported as `needs you`, and a person fixes it or plans the Bug.

## Alternatives

- **Refactor the old loop step by step.** Rejected: its rules interlock, so each step has to keep all four limits, the path lists and the risk floor working, and the size barely moves.
- **Keep the risk levels.** Rejected: with `deliver.mergeProtected` on in 12 of 14 repositories and `ready` as the acceptance, the level only picks the review tier and a floor that the review already sees; a strong review for every pull request costs less than the code that keeps the levels consistent.
- **A declared workflow** (GravionLabs/partition). Stopped by its ADR 0002 (2026-11-28): four gates of the loop needed a code escape hatch, more than its exit criterion allowed, so the policy could not be declared in the schema.
