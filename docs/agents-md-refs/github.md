# Group `github`

- Milestones (ADR 0010): an Objective or an Epic never gets one, and a PBI or Bug only without a parent issue. `github-milestone`, `github-issue`, `github-release`, `planner` and `roadmap` state the rule: change all.
- `github-release` `finish` closes a milestone through `github-milestone` `close --move-to`; `roadmap` `Set-IssueMilestones.ps1` calls its `-Mode assign`.
- `github-release` `Get-PublishState.ps1` writes events of the `ci@1` profile: a new field goes into `schema/ci-profile.schema.json`.
- `github-project`: `Sync-ProjectNeeds.ps1` and `NeedsRules.psm1` are copies of GravionLabs/ci `project/github-project`.
- `github-release` and `github-milestone` keep the common part in `SKILL.md`; each mode loads its one reference file.
