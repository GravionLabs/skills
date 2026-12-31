# Back-merge of `main` into `release/next`

Needed after a hotfix on `main` (`defaultIsAncestor` false). A squash drops the ancestry and the release PR conflicts again, so it must be a real merge commit via PR:

1. Branch `chore/<nr>-back-merge-main` from `origin/release/next`, `git merge origin/main`, resolve any conflicts as below, commit the merge.
   - `CHANGELOG.md`, and only this file, has a fixed side: `main`, which holds the released entries (`git checkout origin/main -- CHANGELOG.md`).
   - Resolve every other conflict by content, so that the effect of the hotfix stays and the changes of `release/next` stay too. `git log -p origin/release/next..origin/main -- <file>` shows what `main` changed.
   - Unclear how to keep both: stop, commit and push nothing, and show the owner the conflicting files and the commits of `main` that touch them. Continue with the owner's resolution.
2. PR into `release/next` with `github-pull-request`, body `Closes #<issue>` (the `pr-checks` readiness check demands it; open a chore issue if none exists). The body also lists each conflict and how it was resolved (file, commits of `main`, resolution), or states that there were none.
3. Merge with `gh pr merge <nr> --merge`. The `release/**` ruleset of GravionLabs/ci (`Set-RepoRulesets.ps1`) allows `merge` and `squash`; where a ruleset allows only `squash`, the owner adds `merge`: the skill never changes a ruleset.

With a merge queue on `release/next`, step 3 is instead: the owner merges with `gh pr merge <nr> --merge --admin` past the queue; the ruleset is not changed for it. `--admin` needs the owner in the bypass list of the ruleset.

4. Run `Get-ReleaseState.ps1 -Mode finish` again: `defaultIsAncestor` true, then `finish` continues.
