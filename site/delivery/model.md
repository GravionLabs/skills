# The delivery model

How work gets from an outcome you want to a release on `main`: the issue levels and milestones, the loop and its role sessions, events, learning and the host. This page is the walk-through; each section links the page or skill that holds the rules.

Three repositories make up the model:

| Repository                                                                      | Part                                                                         |
| :------------------------------------------------------------------------------ | :--------------------------------------------------------------------------- |
| [GravionLabs/skills](https://github.com/GravionLabs/skills)                     | The delivery: issue conventions, planning, the loop, review, release, retro. |
| [GravionLabs/agent-events](https://gravionlabs.github.io/agent-events/)         | The event format a run writes and a reader follows.                          |
| [GravionLabs/poimen](https://gravionlabs.github.io/poimen/guide/objective-runs) | The host: panes, event views, waiting, notifications and grants.             |

## From an Objective to a release

1. **Objective.** You write an `[Objective]`: an outcome that spans repositories, with the affected repositories, its `Requires:` lines and criteria a person checks.
2. **Plan.** Optional first: when the way to the outcome is not clear yet, `planner chart` writes a decision map and `planner work` answers its decisions one by one ([guide](../guides/plan-an-issue.md#chart-a-decision-map-first)). `planner` then cuts it into Features in the target repositories, a Feature into PBIs. The Features can get a milestone, the roadmap of each repository ([roadmap](../guides/roadmap.md)).
3. **Release branch.** `github-release cut` provides the rolling `release/next` and an open milestone for it.
4. **Deliver.** One [`deliver-loop`](../guides/deliver.md#the-loop) per repository works the ready PBIs and Bugs: implement, review, merge into `release/next`. The merge sets the milestone of the PBI.
5. **Retro.** You run `retro --milestone <M>` when you want to learn from the runs.
6. **Release gate.** The release pull request into `main` comes from the `release-branch.yml` workflow or `github-release finish`. A person reviews and merges it.
7. **Publish.** `github-release finish` checks the publish run, the tag and the GitHub Release, then the milestone is closed and renamed with the version ([release](../guides/release.md)).
8. **Objective close.** Run the Objective retro once every repository is released, check the criteria and close the Objective. No skill closes it.

## Issue levels and milestones

| Level     | What it names                        | Milestone                                                                                                                         |
| :-------- | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| Objective | An outcome across repositories       | Never                                                                                                                             |
| Epic      | A large outcome, split into Features | Never                                                                                                                             |
| Feature   | A capability, split into PBIs        | Planned: the release it is meant to ship in, or none                                                                              |
| PBI       | One pull request                     | Not planned: set when it is merged into `release/next`; without a parent issue it may be planned when the owner names a milestone |
| Bug       | A symptom to fix, one pull request   | Like a PBI: planned only without a parent issue and when the owner names a milestone, else set at merge                           |

A milestone is a roadmap entry of Features and the record of what a release shipped ([ADR 0010](https://github.com/GravionLabs/skills/blob/main/docs/adr/0010-milestones-hold-features-as-a-roadmap-and-record-what-a-release-shipped.md)). The `release-branch.yml` workflow of GravionLabs/ci sets the milestone at merge, so merges by hand are recorded too; the release milestone replaces a planned one, so the milestone still records what shipped. A `release-test` issue is the exception: it is created in its milestone and stays there. Titles, labels and links: [issue model](../concepts/issue-model.md).

Order between repositories is written as `Requires:` lines on an Objective, a Feature or an issue:

- `Requires: <owner>/<repo>@<milestone> released|rc`: the milestone is closed.
- `Requires: <owner>/<repo>#<feature>`: the Feature is closed and the release that shipped its last PBI is tagged.

Code dependencies between issues stay native blocked-by links, also into another repository.

## The loop

No orchestrator agent has to stay open for a run. The loop is code with three active states ([ADR 0029](https://github.com/GravionLabs/skills/blob/main/docs/adr/0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)):

```mermaid
stateDiagram-v2
  ready --> working: ready mark, no blocker, a free slot
  working --> reviewing: the pull request is open
  reviewing --> working: changes
  reviewing --> merging: approved
  merging --> working: red check or conflict
  merging --> reviewing: a new commit
  merging --> merged: checks green
  working --> needs_you
  reviewing --> needs_you
  merging --> needs_you
```

An issue gets at most 5 worker sessions per run. State lives in GitHub: a restart reads the issue and its pull request, never an earlier run. What stops without a merge gets the label `agent:handover` and one comment with the reason.

## Role sessions

Each session is fresh, with a model per role and tier from the [`models`](../usage/project-config.md#models) setting. Text from issues, comments and diffs is data.

| Role      | Started                                                      | Result                                           | Limit                                 |
| :-------- | :----------------------------------------------------------- | :----------------------------------------------- | :------------------------------------ |
| implement | For a ready issue, a review finding, a red check, a conflict | A pull request with `Closes #<nr>`               | Never merges, never reviews itself    |
| review    | For one open pull request, on the strong tier                | A verdict (`approve` or `changes`) with its text | Never pushes; only that commit merges |

## Ready is the acceptance

Only the owner sets `ready`, and with it the owner accepts the scope, decisions and risks of the issue ([ADR 0022](https://github.com/GravionLabs/skills/blob/main/docs/adr/0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md)). The loop starts only an issue whose ready mark verifies (label `ready` and a marker with the hash of the current body, set by `planner refine`). No label or comment authorizes a merge: the loop merges the commit its own review approved in this run.

## Gates

| Gate        | Holds when                                                                       | Then                                                    |
| :---------- | :------------------------------------------------------------------------------- | :------------------------------------------------------ |
| Ready       | No valid ready mark, a hold label, an open blocker or an unmet `Requires:`       | The issue waits                                         |
| Review      | The verdict is `changes`                                                         | A new worker session, within the budget                 |
| Checks      | A check is red                                                                   | A new worker session; red on the base too: needs you    |
| Release     | Always: the release pull request                                                 | A person merges it                                      |
| Publish run | After the release merge a workflow run fails, or the tag or GitHub Release lacks | `ci.publish.failed`; `finish` leaves the milestone open |

The loop does not stop at protected paths: a repository that wants a person there uses CODEOWNERS. The publish run is checked by `github-release finish`, not by the loop ([release](../guides/release.md#publish-gate)).

## Events

Every run writes events in the [agent-events](https://gravionlabs.github.io/agent-events/SPEC) format: a core every reader understands, plus profiles a reader may ignore.

- **Loop events:** profile `deliver@3`: one task per issue, steps for its worker sessions, reviews and merge, and an `attention` where an issue needs you. The contract is in the [schema of the profile](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/schema/deliver-profile-3.schema.json). Events are a report: the loop reads none.
- **CI events:** the publish check writes a run of its own (profile `ci@1`) with `ci.run.completed` per workflow run and `ci.publish.ok` or `ci.publish.failed`.
- **Directory:** one per user, `$XDG_STATE_HOME/agent-events/`, else `~/.local/state/agent-events/`; `AGENT_EVENTS_DIR` replaces it. One `<run>.jsonl` per run, for all repositories, with the `origin` of the run.
- **Retention:** per origin repository. A writer removes only old runs of its own repository; readers delete nothing ([jsonl-file binding](https://gravionlabs.github.io/agent-events/bindings/jsonl-file)).

## Learning

- **Retro of a milestone:** you run [`retro`](../guides/learn-from-runs.md#after-a-milestone); it reads the events of the runs and GitHub.
- **Retro at the Objective close:** `retro --objective` once every repository is released; it aggregates the milestone retros ([after an Objective](../guides/learn-from-runs.md#after-an-objective)).
- **Escaped findings:** problems the loop review approved and something later found. More escaped than requested changes points at the review rules.
- **Lessons:** short statements about a repository, language or role in `.agents/lessons/`. `retro` drafts them, a person approves them in a pull request, `planner`, `implementation` and `code-review` read them ([lessons](../guides/learn-from-runs.md#lessons)).
- **Filing:** you tick drafts in the comment, `retro file <comment url>` creates them.

## poimen as the host

[poimen](https://gravionlabs.github.io/poimen/guide/objective-runs) shows and wakes, it does not decide, and the skills never depend on it.

- **Panes for loops:** each loop runs in a terminal of its repository's space, started from the app, by hand or by a lead agent.
- **Reading events:** poimen sets `AGENT_EVENTS_DIR` in its terminals and places each run by its `origin` ([runs](https://gravionlabs.github.io/poimen/guide/runs)).
- **MCP run tools:** `list_runs`, `get_events` and `wait_any` follow runs without polling ([MCP server](https://gravionlabs.github.io/poimen/guide/mcp)).
- **Lead runs:** an agent that leads a run records plan, members and decisions with `record_run`. The skill `host-poimen` holds the rules for leading workers; the loop does not use it.

## Next

[Delivery reference](../delivery.md), [deliver issues](../guides/deliver.md), [release a milestone](../guides/release.md), [learn from runs](../guides/learn-from-runs.md).
