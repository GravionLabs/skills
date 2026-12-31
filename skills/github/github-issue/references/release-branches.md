# Release Branches

`main` is released code: a push to `main` builds the platform matrices and publishes. A pull request
targets `main` unless a milestone is worked through or a release branch is given as its target: the issues
of a milestone are collected on `release/next` and reach `main` once, with the release PR.

| Branch                                                            | Cut from | Merged into                                             | Strategy                                                                                                                        | CI                                                      |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `release/next` (rolling; `release/<x.y>` only for parallel lines) | `main`   | `main`, once per release, by the `github-release` skill | merge commit (`gh pr merge --merge`), never squash: GitVersion and git-cliff need the individual `feat:`/`fix:` commits         | Linux checks on the PR, platform builds after the merge |
| `<type>/<nr>-<slug>`                                              | `<base>` | `<base>`                                                | squash (the `release/**` ruleset allows only squash; commit title = PR title, a Conventional Commit); into `main`: merge commit | the PR checks                                           |
| `fix/<nr>-<slug>` hotfix                                          | `main`   | `main`                                                  | merge commit (the `main` ruleset allows only merge)                                                                             | Linux checks on the PR                                  |

`release-branch.yml` of GravionLabs/ci keeps the release PR; the owner only merges it. A hotfix goes into `main` and then back into `release/next` (`github-release` `references/back-merge.md`).

## Resolve the base branch `<base>`

Every skill that creates a branch or a PR resolves `<base>` once, in this order, and stops at the
first hit:

1. An explicit `base_branch` input.
2. A milestone is worked through: `release/next` (missing on origin: `github-release cut` first).
3. A `Release branch: release/next` (or `release/<x.y>`) line in the issue body, else in the body of its parent (follow
   `Parent Feature: #N` / `Parent Epic: #N` lines, one level at a time).
4. The current branch, if it is `release/*`.
5. The default branch (`main`).

Steps 3-5 are one call (steps 1 and 2 pass their branch as `-Branch`); it prints
`{ "base", "source": "input|issue|current|default", "warning" }`. A non-null `warning` means `release/next` is
released and not yet reset (its head is an ancestor of `main` but not equal to it): run `github-release cut` first.

```powershell
pwsh <github-release dir>/scripts/Get-ReleaseState.ps1 -Mode base [-Issue <nr>] [-Branch <base_branch>]
```

`<default>` is the repo default branch (`git symbolic-ref refs/remotes/origin/HEAD --short` minus
`origin/`, fallback `main`).

An issue closes when its PR is merged into the release branch (comment "ships with <milestone>"); "released" means a closed milestone (`github-milestone close`). `github-release` `references/closing.md`.
