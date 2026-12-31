# Release Branches

`main` is released code: a push to `main` builds the platform matrices and publishes. A pull request
targets `main` unless a milestone is worked through or a release branch is given as its target: the issues
of a milestone are collected on `release/next` and reach `main` once, with the release PR.

| Branch                                                            | Cut from | Merged into                                             | Strategy                                                                           |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `release/next` (rolling; `release/<x.y>` only for parallel lines) | `main`   | `main`, once per release, by the `github-release` skill | merge commit (`gh pr merge --merge`), never squash                                 |
| `<type>/<nr>-<slug>`                                              | `<base>` | `<base>`                                                | squash (commit title = PR title, a Conventional Commit); into `main`: merge commit |
| `fix/<nr>-<slug>` hotfix                                          | `main`   | `main`                                                  | merge commit (the `main` ruleset allows only merge)                                |

## Resolve the base branch `<base>`

Every skill that creates a branch or a PR resolves `<base>` once:

1. An explicit `base_branch` input.
2. A milestone is worked through: `release/next` (missing on origin: `github-release cut` first).
3. Otherwise the script decides.

Steps 1 and 2 pass their branch as `-Branch`:

```powershell
pwsh <github-release dir>/scripts/Get-ReleaseState.ps1 -Mode base [-Issue <nr>] [-Branch <base_branch>]
```

It prints `{ "base", "source", "warning" }`. A non-null `warning` means `release/next` is released and not yet reset: run `github-release cut` first.
