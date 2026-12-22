# ADR 0030: The loop stacks an overlapping issue on an approved predecessor's branch

- Status: Proposed
- Date: 2026-12-20
- Issues: #1881 (Feature #1880)
- Builds on: [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)

## Context

The loop does not start an issue while a running issue has an overlapping `Touches:` line (`startReady` in `scripts/loop/main.mts`, `overlaps` in `scripts/touches.mts`, #1805). The issue waits with `touches the files of #<nr>`. An issue runs from its start until it merged or ended, so the wait covers the review, CI and the merge. ADR 0029 states the states and transitions and says nothing about overlaps or stacking; `references/loop.md` describes the wait.

Measured in nixe M017.1 (2026-12-19): the worker took about 5 min, the review under 1 min, CI and merge about 5.5 to 16 min. Three overlapping issues waited 14, 36 and 50 min in a chain.

Facts that bound the decision:

- `delete_branch_on_merge` is off in skills, nixe, poimen and ci, so GitHub does not retarget a pull request today (it does so when a merged head branch is deleted). #1815, where the loop deletes merged branches, would trigger it.
- The loop merges into a non-default base with `squash` (`mergeMethodFor` in `loop/github.mts`). After the predecessor's squash merge, the follow-up's branch still holds the predecessor's original commits.
- `ci.yml` of skills and nixe runs on `pull_request` only for `main` and `release/**`: a pull request into a predecessor's branch runs no check. skills lists `edited` in its types, so a retarget runs CI. nixe does not, so a retarget runs nothing until the next push.
- Checks are read per commit (`checks(commit)`, `checkState(commit)`), not per base of a pull request. In a repository whose CI runs on every pull request, the checks of a head pushed while it targeted the predecessor's branch would look like checks against `release/next`.
- Auto-merge on a pull request into a branch without required checks merges at once.
- The lines of the deliver scripts have a fixed ceiling of 5,700 (owner, 2026-12-20).

## Decision

In this record P is the predecessor and the follow-up is the issue stacked on it. The run's base is the base branch of the run (`--base`, for example `release/next`).

**When.** An issue that overlaps running issues may start stacked on one of them, P, when both hold:

- P's review approved P's current head in this run (P is in `merging`).
- Every running issue the follow-up overlaps is P or below P in P's stack.

Otherwise it waits as today. Chains are allowed: C on B on A. Only a `Touches:` overlap stacks; a `blocked-by` link or a `Requires:` line holds as before.

**How.** The follow-up's worker gets `--base <P's branch>`. It branches from `origin/<P's branch>`, opens its pull request into P's branch and takes P's later fixes with `git merge origin/<P's branch>`. It never rebases and never force-pushes. The review of the follow-up diffs against P's branch.

**Never merged while stacked.** The loop neither merges nor enables auto-merge for a pull request whose base is not the run's base.

**Retarget.** After P merged, the loop does this itself, in this order:

1. It retargets the follow-up to the run's base (`PATCH pulls/<n>` with `base=<base>`), whether or not GitHub already did so on a branch delete.
2. It reads the tip of the run's base, merges `origin/<base>` into the follow-up's branch and pushes. A conflict starts a worker with cause `conflict`.
3. It merges the follow-up only at a head that contains that tip and was pushed after the retarget. Every check of that head then ran after the retarget, against the real base. A head that already contains the tip before the retarget gets an empty commit, pushed after it.

The new head is a new commit, so it is reviewed before it merges, as ADR 0029 requires: an approval holds for one commit only.

**The loop pushes this merge itself.** A `git merge` without a conflict takes seconds and uses no budget. A worker session for it takes about 5 min and counts in the budget of 5. Only a conflict needs a session. This is the first push of the loop: until now only workers push.

**Predecessor fails.** When P ends as needs you or is stopped, the follow-up finishes its current session and goes back to waiting with the reason `stacked on #P, which needs you`. Its pull request stays open into P's branch. A later run continues it when P has merged (retarget) or when P is approved again in that run.

**Ends.** Going back to waiting is no new end. ADR 0029 keeps `merged` and `needs you`; the summary lists the follow-up under waiting.

**Line budget.** The implementation, with #1815, stays below the ceiling of 5,700 lines of the deliver scripts. The baseline of the ratchet was 5,190 when this was written, which leaves 510 lines. The ceiling does not move for stacking.

**Branch deletion (#1815).** A branch that is the base of an open pull request is kept. The loop's retarget comes first; only then may P's branch go.

**Merge queue (#1634).** Stacking does not need the queue and does not replace it. A follow-up is never queued while stacked; after its retarget it takes the same merge path as every other pull request.

## Consequences

- A link of a chain no longer waits for P's CI and merge (about 5.5 to 16 min in the measurement) before its worker starts. It still merges after P, and its CI runs again after the retarget.
- A follow-up costs more: at least one more review, of the head with the base merged in, and one more CI run where CI also runs on the stacked pull request.
- The overlap that stacks an issue also makes conflicts likely: after P's squash merge, git compares P's original commits with the squash commit, and lines the follow-up changed on top of P's can conflict. Such a conflict costs one session of the budget.
- A follow-up whose P fails has work that is built on changes nobody merged. It stays open until P merges or is approved again; if P is dropped, a person closes the follow-up's pull request and the issue is delivered again.
- The wait for P is no missing merge: the 60 minutes after which a pull request without a merge is `needs you` count for a follow-up only from its retarget.
- The loop now finds a pull request whose base is another issue's branch. It reads the stack from that base on GitHub, which stays the only state (ADR 0029).
- The loop writes to branches. A failed push of the base merge must be handled like any other refused write, and the loop never force-pushes.

## Alternatives

- **Wait as today.** Simple and without a second base, but each link of a chain costs P's full CI and merge time.
- **A merge queue (#1634).** It tests pull requests together and orders merges, but it takes approved pull requests. The follow-up's worker would still start only after P merged.
- **GitHub's retarget on branch delete alone.** It needs `delete_branch_on_merge` or #1815, merges nothing into the follow-up's branch, and runs no CI in a repository like nixe whose `ci.yml` does not list `edited`. Old checks of the head would count for the new base.
- **A worker session for the base merge.** No push by the loop, but about 5 min and one of 5 sessions for a command that usually needs no judgment.
