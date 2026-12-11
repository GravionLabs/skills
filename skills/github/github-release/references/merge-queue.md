# Merge queue in the rulesets

```powershell
pwsh scripts/Set-MergeQueue.ps1 [-Repository <owner/repo>] [-WhatIf] [-Remove]
```

Adds the rule `merge_queue` to every active branch ruleset that targets the default branch or `refs/heads/release/**` and requires status checks; `-Remove` takes it out. It writes outside the repository and needs admin rights: run `-WhatIf` first. A second run writes nothing. It creates no ruleset and changes no workflow.

## Parameters of the rule

| Parameter                           | Value                                                                                         |
| :---------------------------------- | :-------------------------------------------------------------------------------------------- |
| `merge_method`                      | the one of the `pull_request` rule: `SQUASH` for `release/**`, `MERGE` for the default branch |
| `grouping_strategy`                 | `ALLGREEN`                                                                                    |
| `max_entries_to_build`              | 5                                                                                             |
| `max_entries_to_merge`              | 5                                                                                             |
| `min_entries_to_merge`              | 1: one pull request is a group                                                                |
| `min_entries_to_merge_wait_minutes` | 0: the queue does not wait for more                                                           |
| `check_response_timeout_minutes`    | 20 (the delivery loop waits 30)                                                               |

With the rule on the default branch the script also sets `merge_commit_title=PR_TITLE` and `merge_commit_message=PR_BODY` of the repository, so a merge commit of the queue keeps the title `<PR title> (#n)`. `-Remove` leaves both.

## Check of the workflows

Every required check must be reported in a merge group, else the queue waits for it until the timeout. Before the first write the script maps each check to a job: by its `name` (else its id), `<caller job> / <job>` for a reusable workflow, and the matrix or expression part of a name as a wildcard. It reads the workflows of the default branch, and of `release/next` (else the default branch) for `release/**`. A check without a job, or a workflow without the `merge_group` trigger: exit 1, nothing is written, the check and the workflow are named. A check of a third-party CI has no job and stops the script too.

```yaml
on:
  pull_request:
  merge_group:
```

## Where there is no merge queue

GitHub offers it in public repositories of an organization and in private ones of an organization on Enterprise Cloud. Elsewhere (also a user-owned repository), and where GitHub refuses the rule, each ruleset is `skipped` with the reason, exit 0.

## What the owner sees in a pull request

"Merge when ready" replaces the merge button; `gh pr merge <nr>` adds the pull request to the queue. The queue runs the required checks on the pull request merged onto the base and merges when they are green; a red or timed-out group takes it out of the queue. A back-merge goes past the queue: `back-merge.md`.
