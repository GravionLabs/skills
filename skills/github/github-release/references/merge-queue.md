# Merge queue in the rulesets

```powershell
pwsh scripts/Set-MergeQueue.ps1 [-Repository <owner/repo>] [-WhatIf] [-Remove]
```

Adds the rule `merge_queue` to every active branch ruleset that targets the default branch or `refs/heads/release/**` and requires status checks; `-Remove` takes it out. It writes outside the repository and needs admin rights: run `-WhatIf` first. A second run writes nothing. Every required check needs a workflow that runs on `merge_group`; without one the script exits 1, names it and writes nothing.

## Where there is no merge queue

GitHub offers it in public repositories of an organization and in private ones of an organization on Enterprise Cloud. Elsewhere (also a user-owned repository), and where GitHub refuses the rule, each ruleset is `skipped` with the reason, exit 0.

## What the owner sees in a pull request

"Merge when ready" replaces the merge button; `gh pr merge <nr>` adds the pull request to the queue. The queue runs the required checks on the pull request merged onto the base and merges when they are green; a red or timed-out group takes it out of the queue. A back-merge goes past the queue: `back-merge.md`.
