# Group `github`

- The milestone rule (ADR 0010) stands once, in `github-milestone` `SKILL.md`; `github-issue`, `github-release` and `planner` point to it.
- `github-release` `finish` closes a milestone through `github-milestone` `close --move-to`.
- `github-release` `Get-PublishState.ps1` writes events of the `ci@1` profile: a new field goes into `schema/ci-profile.schema.json`.
- `github-project`: `Sync-ProjectNeeds.ps1` and `NeedsRules.psm1` are copies of GravionLabs/ci `project/github-project`.
- `github-release` and `github-milestone` keep the common part in `SKILL.md`; a mode loads only the reference file `SKILL.md` names for it.
