# cut

1. `action: create`: create `release/next` from the default branch and push it with upstream. Without a checkout to switch: `pwsh scripts/New-ReleaseNext.ps1` pushes the default branch to `refs/heads/release/next` (JSON `status`: created, present, refused, unreachable).
2. `action: fast-forward`: move `release/next` to the default branch without deleting it (#528): `git push origin origin/<default>:refs/heads/release/next` (the release merge commit makes it a fast-forward; no force push, no `+semver` commit), then `git fetch origin` and `git checkout -B release/next origin/release/next`. Open PRs into `release/next` keep their base. The push to `release/**` triggers `release-branch.yml` as before.
3. Open milestone: run `SKILL.md` `## Open milestone` after step 1 or 2, also on `noop`.
4. A `staleLines` entry was released; never reuse it. Report `git push origin --delete release/<x.y>`; the owner runs it (the guardrail blocks it in a session). Continue with the cut. `releaseWorkflow` false: tell the user the repo does not close issues at merge into `release/*` and offer to copy `templates/release-branch.yml` to `.github/workflows/release-branch.yml` (never silently, one PR per repo, `references/closing.md`).
5. With `--feature <nr>`: insert `Release branch: release/next` as the second line of that issue's body (`gh issue view <nr> --json body`, then `gh issue edit <nr> --body-file -`), the `Parent ...` line stays first.

## Gotchas

- Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`, as `templates/release-branch.yml`), never `@main` or a commit SHA; third-party actions stay SHA-pinned where the repository requires it.
