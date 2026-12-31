# /github-release

## Usage

```
/github-release cut [--feature <nr>]
/github-release finish [major] [release/next|release/<x.y>]
/github-release help
```

Cuts the rolling `release/next` branch, or finishes it with the release PR into the default branch.

## Arguments and flags

- `cut`: creates `release/next` from the default branch when absent, moves it to the default branch by a fast-forward after a release (never deleted), creates the next `M<nnn>` milestone when none is open (also a `finish` after it moved `release/next`), reports stale `release/<x.y>` lines; offers the `release-branch.yml` caller workflow when the repo has none.
- `--feature <nr>`: with `cut`, records `Release branch: release/next` as the second line of that Feature issue.
- `finish`: reports the release PR, or opens it when CI has none; you merge it (`gh pr merge <nr> --merge`), never the skill; once merged, a later `finish` moves `release/next` to the default branch by a fast-forward (it is never deleted). It first recreates a `release/next` that GitHub deleted at the merge and retargets the moved PRs (`pwsh scripts/Repair-ReleaseNext.ps1`).
- Milestone: the release job closes it. One it left open is closed by a later `finish`: `/github-milestone create` first, then `close M<nnn> --move-to M<nnn+1>`, after one question.
- Publish check: a `finish` after the merge first runs `pwsh scripts/Get-PublishState.ps1 -Sha <merge commit> -Wait -Rerun [-Events <dir>]`; it waits for the workflow runs on that commit (at most 30 min), re-runs failed jobs once and checks the tag and the GitHub Release. Not `ok`: the milestone stays open.
- `--yes`: with `finish` after the merge, closes that milestone without asking.
- `major`: with `finish`, adds one empty commit with `+semver: major` (not again when one exists).
- `release/next` or `release/<x.y>`: the branch to finish; default is the current release branch, else `release/next` on origin.

## Examples

- `/github-release cut`
- `/github-release cut --feature 42`
- `/github-release finish`
- `/github-release finish major`
- `/github-release finish release/1.4`

## Config

- `release.test.gate` (`.agents/config.json`): `true` makes `finish` refuse while the `release-test` issue of the milestone is open; default `false`, it only warns.

## See also

- `references/closing.md`
- `github-issue` (`references/release-branches.md`), `github-pull-request`, `github-milestone`
