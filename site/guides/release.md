# Release a milestone

From a milestone to a release on `main`: plan Features into it, cut `release/next`, deliver the work, let a person merge the release PR and check the publish. Where this sits in the whole path: [delivery model](../delivery/model.md).

> [!TIP]
> **Prerequisites**
>
> - `gh auth status` works, a clean `git status`, run from the repository root.
> - The ruleset on `release/next` below. It is the hard gate: a red or missing required check blocks a merge.
> - "Automatically delete head branches" off ([why](#keep-release-next-after-the-merge)).

## The path

```mermaid
flowchart LR
  C[cut release/next] --> M[Features in milestone M003]
  M --> D["deliver-loop M003"]
  D --> T[retro]
  T --> F[release PR]
  F --> P[a person merges into main]
  P --> G[publish gate]
  G --> X[milestone closed]
```

## 1. Cut `release/next`

```text
Cut a release.
```

`github-release cut` creates the rolling `release/next` from `main`. A branch that holds unreleased work is never reset; a released one is moved to `main` by a fast-forward; a fresh one is left as it is. When no `M<nnn>` milestone is open, `cut` creates the next one, so every merge has a milestone to land in. PBI pull requests target this branch. Rules for the branch types and merge methods: `references/release-branches.md` of `github-issue`.

## 2. Create and inspect the milestone

To spread many open issues over several releases first, plan them with [`/roadmap`](roadmap.md); it sets the `M<nnn>` milestones and keeps `ROADMAP.md`.

Milestones are the releases: the planned ones hold Features as a roadmap, and every merge records what shipped ([milestones](../delivery/model.md#issue-levels-and-milestones)). Name them `M<nnn>` or `M<nnn> <Topic>` (`nnn` a three-digit number, `M001` to `M999`; optional topic, no version; `M003 Market data`; the lookup accepts `M11` for `M011`, and `create -Name M15` creates `M015`); on close the version is added at the end (`M003 Market data (x.y.z)`). The number sets the order, the topic is ignored for it and `M003` finds `M003 Market data`. Existing `x.y.z` titles stay valid.

To put a milestone between two open ones, use a sub-number: `/github-milestone create M001.1` sorts between `M001` and `M002` (numerically per part: 1, 1.1, 1.2, 2, 10), `M001` never finds `M001.1`, and `current` stays the lowest open one. For a clean sequence use `/github-milestone insert M002 --dry-run`, then `/github-milestone insert M002`: every open `M<kkk>` with k ≥ 2 (and its sub-numbered ones) moves up by one, from the highest down, then `M002` is created. Closed milestones are never renamed (`M001 (0.1.0)` carries its version, nothing can come before it). `insert` lists what it does not rewrite: old names in issue bodies, `ROADMAP.md` and `release-review-M<n>.json` state files; you decide. `deliver` uses the sub-number as state key (`M001.1`, not `M001`).

```text
/github-milestone create M003
/github-milestone current
```

`current` is the lowest open `M<nnn>` (a legacy `x.y.z` milestone above the latest `v<x.y.z>` tag comes first). It lists its open issues grouped as ready, blocked, `needs-decision`, `needs-refinement` and claimed, including the open PBIs and Bugs below its Features (`via #<feature>`), plus the shipped ones and the release PR. Assign the planned Features to the milestone before you deliver: `/github-milestone assign M003 #12 #13` (`none` clears it). A PBI or Bug with a parent issue is not planned into a milestone: it gets one at merge; one without a parent issue may be planned with `assign` when you name the milestone (the merge replaces it with the release milestone). Set milestones only this way, never with `gh issue edit --milestone`.

## 3. Deliver the milestone

```powershell
deliver-loop M003
```

The open PBIs and Bugs below the Features of the milestone are delivered into `release/next` ([deliver guide](deliver.md#the-loop)): a fresh session per issue, a review session per pull request, and a merge once the review approved and the checks are green ([gates](../delivery/model.md#gates)). `deliver-loop <nr>` with the number of a Feature delivers that Feature.

## 4. Retro and release pull request

When nothing is left, run the [retro](learn-from-runs.md#after-a-milestone) of the milestone if you want one. The release pull request from `release/next` into `main` comes from the workflow or `github-release finish`; a person merges it. From a retro comment, tick the drafts and lessons you want and run `retro file <comment url>`. Review the whole diff `origin/main...origin/release/next` there (`code-review` can do it). Details: [delivery reference](../delivery.md#release-pull-request).

## 5. Finish: release PR and changelog

CI keeps the release PR current. To open it by hand:

```text
Finish the release with an updated changelog.
```

`github-release finish` opens the release PR from `release/next` into `main` (merge commit, never squash, so the `feat:` and `fix:` commits stay visible to GitVersion and git-cliff). It refuses when the branch is behind `main`, has nothing to release, was already released or has open PRs against it. `finish major` adds a deliberate major bump.

### Changelog

On first use `finish` installs git-cliff, creates `cliff.toml` from its template and adds a `changelog` script (`references/cliff-setup.md` of `github-release`). It does not edit `CHANGELOG.md`: the release job on `main` regenerates it with git-cliff, tags the version, publishes it and closes the issues of the release's PRs. Commit titles produced by `github-issue` and `github-pull-request` already follow the conventional-commit format git-cliff expects. `/github-release help` prints the usage.

## 6. A person merges into `main`

Review the release PR, then merge it with a merge commit:

```bash
gh pr merge <nr> --merge
```

The loop and `finish` never merge it and never wait for it. `release/next` is never deleted, provided "Automatically delete head branches" is off ([ruleset](#ruleset-on-release-next)). If GitHub deleted it anyway, the next `finish` recreates it from `main` and retargets the pull requests GitHub moved to `main`. After the merge the next `github-release finish` (or `cut`) moves it to `main` by a fast-forward for the next release, and open PRs into it keep their base.

## Publish gate

A merged release PR is not yet a release. Run `finish` again after the merge:

```text
Finish the release.
```

It runs `Get-PublishState.ps1` on the merge commit: the workflow runs, the tag and the published GitHub Release. It re-runs failed jobs once. Only when all is well does it go on to the [milestone](#_7-close-the-milestone); a failed publish stops it and the milestone stays open. The result is written as [events](../delivery/model.md#events) (`ci.publish.ok` or `ci.publish.failed`), so a host shows it with the runs.

## When the release job fails

The release job runs on `main` after the merge of the release PR. When it fails, the release is not finished, even though the release PR is merged. Two transient failures seen so far:

- `actions/attest` fails with `InternalError: error fetching tlog entry - (404) Not Found` (Sigstore). A **draft** release with the artifacts can exist without a tag.
- The tag push fails with `! [remote rejected] v<x.y.z> -> v<x.y.z> (missing necessary objects)`, after the changelog commit reached `main`.

Re-run the failed jobs of that run:

```bash
gh run list --branch main --status failure
gh run rerun <run id> --failed
```

Never create the tag by hand and never open a new release PR. `Get-ReleaseState.ps1 -Mode finish` sets `warning` when the newest release is a draft without a tag and names the failed run when it finds it; such a release is unfinished, not released. A pre-release (`-rc.N`) draft is no failure and is not reported.

## After a hotfix

A hotfix goes straight into `main` and must come back into `release/next`, otherwise `finish` stops (`main` is not an ancestor of `release/next`; `Get-ReleaseState.ps1` reports `defaultIsAncestor` and `mergeConflicts`). The back-merge is a real merge commit, not a squash, which would drop the ancestry:

1. Branch from `release/next`, merge `origin/main`. `CHANGELOG.md` takes the side of `main`, which holds the released entries. Every other conflict is resolved by content, so that the hotfix keeps its effect; when that is not clear, the skill stops and shows you the conflicting files and the commits of `main`.
2. Open a PR into `release/next` with `Closes #<issue>` in the body. The body lists each conflict and how it was resolved.
3. Allow the `merge` method in the ruleset for this one PR, merge with `gh pr merge <nr> --merge`, set the ruleset back to `squash` only.

With a [merge queue](#merge-queue) on the branch, merge the back-merge past it with `gh pr merge <nr> --merge --admin` (you need to be in the bypass list of the ruleset); the ruleset stays as it is.

The skill never changes the ruleset; the decision is per back-merge, not a permanent `merge` method. Details: back-merge section of `github-release`.

## Ruleset on `release/next`

`deliver-loop` squash merges into `release/next` without asking once the review approved and the checks are green. The ruleset is what makes that safe: a red or missing required check blocks the merge whatever a session does. To see the required checks of the base:

```bash
gh api repos/{owner}/{repo}/rules/branches/release/next --jq '.[].type'
```

Without `required_status_checks` in the output the loop ends with exit 3 (`--allow-no-required-checks` overrides).

Settings, in the UI under **Settings > Rules > Rulesets > New ruleset > New branch ruleset**:

- Name `release/next`, enforcement **Active**.
- **Bypass list**: the repository admin role only, mode always. `github-release` pushes the fast-forward of `release/next` as the owner; no bypass for apps or other roles.
- **Target branches**: add target, include exactly `refs/heads/release/next` (a `release/**` pattern would also cover `release/<x.y>` maintenance branches).
- **Require a pull request before merging**, allowed merge methods **Squash** only (PBI branches squash into the release branch).
- **Require status checks to pass**: add your CI checks by name; leave "Require branches to be up to date" off unless you want a rebase per PBI.
- **Block force pushes** on. Turn **Restrict deletions** on: `github-release` moves `release/next` by a fast-forward and never deletes it. The rule alone does not keep the branch, see below.

The same through the API (replace `build` with your check names; `integration_id` is optional):

```bash
gh api repos/{owner}/{repo}/rulesets --method POST --input - <<'JSON'
{
  "name": "release/next",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [ { "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" } ],
  "conditions": { "ref_name": { "include": ["refs/heads/release/next"], "exclude": [] } },
  "rules": [
    { "type": "non_fast_forward" },
    { "type": "deletion" },
    { "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"] } },
    { "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "build" } ] } }
  ]
}
JSON
```

### Merge queue

Optional. `pwsh scripts/Set-MergeQueue.ps1 -WhatIf` of `github-release` shows what would change; without `-WhatIf` it adds the rule `merge_queue` to the rulesets of `main` and `release/**`, and `-Remove` takes it out. Every required check must come from a workflow that runs on `merge_group`. GitHub offers a merge queue only to organizations (public repositories, or private ones on Enterprise Cloud).

### Keep `release/next` after the merge

Turn **Settings > General > Automatically delete head branches** off:

```bash
gh api repos/{owner}/{repo} -X PATCH -F delete_branch_on_merge=false
```

With it on, the `deletion` rule does not help: GitHub deletes the head branch as the person who merges, the owner bypasses the rule (admin role, mode always), and every open pull request into `release/next` moves to `main` (#528, #1038). Merged pull request branches are then no longer deleted automatically; delete them with `gh pr merge --delete-branch` or by hand.

Observed on 2026-11-26 in the branch activity of GravionLabs repositories, release PR merged by the owner, ruleset with a `deletion` rule:

| `delete_branch_on_merge` | Admin bypass mode | `release/next` after the merge        | Repository            |
| :----------------------- | :---------------- | :------------------------------------ | :-------------------- |
| on                       | `always`          | deleted seconds after the merge       | skills                |
| off                      | `always`          | kept                                  | gantry, agent-scripts |
| on or off                | `pull_request`    | not verified, do not rely on the mode |                       |

`Get-ReleaseState.ps1` warns when the setting is on and the `deletion` rule is missing or bypassed by the admin role in mode `always` (it reads the bypass list, which needs admin rights).

The `main` branch has its own ruleset that allows merge commits only, for the release PR. Check the result with the `gh api .../rules/branches/release/next` call above.

## 7. Close the milestone

The release job closes the milestone itself: once it has tagged `v1.3.0` (`close-milestones` of the `gh-release` action of GravionLabs/ci), every open milestone whose issues all shipped with the release is closed and renamed `M003 (1.3.0)`. A milestone with open issues stays open, and the job names it and the issues in a notice. Nothing is left to do after the merge except `/github-milestone create M004` when the next work starts.

`github-release finish` first checks the publish (`Get-PublishState.ps1`: the workflow runs on the merge commit, the tag and the GitHub Release; failed jobs are re-run once) and leaves the milestone open when it did not succeed.

If the job did not close it (a failed step, a pre-release, a milestone with leftovers), repair it by hand. The later `github-release finish` after the merge prints this hint for the lowest open `M<nnn>`, with the version taken from the tag:

```text
/github-milestone create M004
/github-milestone close M003
```

With open issues left, create the next milestone first and move them: `/github-milestone create M004`, then `/github-milestone close M003 --move-to M004`. `--move-to` needs the target to exist and be open, so `create` always comes before `close ... --move-to`; `create` is idempotent. Legacy repositories whose open milestone is named `x.y.z` get the old hint: `create` the next `x.y.z` milestone first, then `/github-milestone close 1.3.0 [--move-to <next>]`.

`close` needs the release tag: without `--version <x.y.z>` it takes the newest tag not yet assigned to a milestone (when every tag is assigned, the error names `--version <x.y.z>`), and renames `M003` to `M003 (1.3.0)` (`M003 Market data` to `M003 Market data (1.3.0)`) while closing it. One release can ship several milestones: with an explicit `--version <x.y.z>` a version that another milestone already carries is accepted, so `close M016 --version 5.0.0` and `close M017 --version 5.0.0` both give `(5.0.0)`; the tag must exist. Open issues stay, and nothing is renamed or closed, unless you pass `--move-to M<nnn>`, an existing open milestone that receives them (create it first). Pull requests are not moved. `--move-to` applies the milestone rule of `assign` first: an open Epic, or a PBI or Bug with a parent issue, stops the close and nothing changes (`--force` accepts such a PBI or Bug, `--dry-run` only reports). A milestone that is already closed is left as is. `close` renames only to add the version, never edits the due date or deletes a milestone. To rename a legacy `x.y.z` milestone (or any open one) use `/github-milestone rename <name> <new title>`: `rename 0.2.0 "M002 (0.1.1)"` (the version comes from the new title, the number of an `M<nnn>` never changes, closed milestones are refused).

## Migrate legacy milestones

A repository with `x.y.z` milestones moves to `M<nnn>` in one pass; no flag day is needed, legacy titles keep working meanwhile. Worked example: tamias, whose milestone `0.2.0` shipped as `v0.1.1`. The number follows the order of the releases, the version in the parentheses is the tag that shipped. A repository with short numbers (`M1`, `M11`) migrates its titles once with `/github-milestone renumber --dry-run`, then `pwsh scripts/Get-Milestones.ps1 -Mode renumber -DryRun`, and `-Mode renumber` after approval (`-Repo o/r` for one repository, or `-AllRepos -Owner <owner>` for every non-archived repository of the owner); `renumber` prints `renames[]` (number, state, old, new), `skipped[]` and `summary`; old titles in issue bodies and `ROADMAP.md` are not rewritten (only `insert` lists them, in `references[]`), so update those by hand.

| Legacy title | New title      | State                      |
| :----------- | :------------- | :------------------------- |
| `0.1.0`      | `M001 (0.1.0)` | shipped, close             |
| `0.2.0`      | `M002 (0.1.1)` | shipped as `v0.1.1`, close |
| `0.3.0`      | `M003`         | open                       |
| `0.4.0`      | `M004`         | open                       |

1. Rename every milestone, shipped or open: `/github-milestone rename 0.1.0 "M001 (0.1.0)"`, `/github-milestone rename 0.2.0 "M002 (0.1.1)"`, `/github-milestone rename 0.3.0 M003`, `/github-milestone rename 0.4.0 M004`. `rename` takes open milestones only, so rename before you close; the version comes from the new title. The rename of `0.3.0` makes the target `M003` exist for step 2; do not `create` it first, a taken title is refused.
2. Close the shipped milestones and move their open issues: `/github-milestone close M001 --version 0.1.0` and `/github-milestone close M002 --version 0.1.1 --move-to M003`. The target must exist and be open before `close --move-to` (#226), so the renames come first; without `--move-to` a milestone with open issues stays open and unchanged.
3. Check with `/github-milestone list`, then create the next milestone with `/github-milestone create M005` when work starts.

Older versions of `deliver` kept state in `release-review-<title>.json` (`<git-common-dir>/.agents/state/`). Such files (`release-review-0.3.0.json`) stay as history; `deliver-loop` does not read them.

Also update the places of the migrated repository that name a milestone by version. In tamias these are the headings of `docs/roadmap.md` (`## 0.3.0` becomes `## M003`), plus any milestone named by version in scripts, notes or issue templates; run `deliver-loop M003` from then on.

## Next

[Delivery model](../delivery/model.md), [deliver issues](deliver.md), [delivery reference](../delivery.md).
