# ADR 0025: The Bug of a red base is delivered without a ready mark

- Status: Superseded by [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md)
- Date: 2026-12-13
- Issues: #1616
- Amends: [ADR 0022](0022-ready-is-the-acceptance-and-the-loop-merges-what-stays-within-the-ready-issue.md): the one issue that is delivered without the owner's ready answer.

## Context

With `deliver.requireReady: true` only an issue with a valid ready mark starts. A red base is repaired by a Bug that the loop files itself (`reportBaseRed`, marker `<!-- deliver-base-red -->`) and delivers first. That Bug never has a ready mark, so it was refused as `not ready` at once: the base stayed red, every later pull request was set aside for the red check, and the run ended blocked. In the runs from 2026-12-05 to 2026-12-09 the Bug was refused in all 8 attempts, and 17 of the 73 set-aside issues of these runs go back to it.

## Decision

1. **The Bug of a red base that the loop filed or reused in this run starts without a ready mark.** `readyReason` of the tracker gives no reason for it. The exception is the number `reportBaseRed` returned in this run, not the marker: an issue that only carries the marker is judged as any other and stays `not ready`.
2. **The loop merges its pull request by the rules of an issue without a ready mark**: an approving review, green checks and a level in `## Risk` of the pull request. A protected path, and every change under `.github/workflows/`, still goes to the owner.
3. **The Bug states a risk floor**: the body the loop writes has `## Risk` with `Level: low.`; the pull request states the level of its own change.
4. **The author check stays**: a Bug with the marker of an author without write access is neither reused nor started.

## Consequences

- A red base no longer blocks a `requireReady` run: the repair runs unattended and the rest of the run goes on.
- One path around the ready gate exists. It is bounded by what the loop itself wrote in this run, by the review, by the green checks of the base and by the protected-path rules; the owner sees the merge in the release pull request.
- A second run does not inherit the exception of the first: it reuses the open Bug through `reportBaseRed` only when its base is red again.

## Alternatives

- **The loop sets the ready mark on its own Bug.** Rejected: the mark is the owner's acceptance (ADR 0022); a mark written by the loop would make it meaningless.
- **Accept every issue with the marker.** Rejected: anyone with write access could write the marker on any issue and pass the ready gate.
- **Hand the Bug to the owner.** Rejected: the run stays blocked until the owner answers, which is today's failure.
