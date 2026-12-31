# Closing issues at merge

`Closes #n` fires only on the default branch. `release-branch.yml` of GravionLabs/ci therefore closes an issue when its PR is merged into `release/*` (comment "ships with <milestone>"), and its PBI and Feature once all their children are closed; an Epic never. "Released" is a closed issue in a closed milestone. Permissions and secrets: README of GravionLabs/ci.

A reverted PR reopens nothing: reopen its issues by hand (`gh issue reopen <nr>`) and comment why.
