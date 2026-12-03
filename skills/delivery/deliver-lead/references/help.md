# /deliver-lead

Leads delivery on a worker host. A PBI or Bug: an implementer worker, a reviewer worker, the gate scripts and the merge. A Feature, Epic or milestone: the leaf flow of each open PBI and Bug of its tree in `blocked-by` order, `deliver.parallel` at once, and for a milestone the release gate at the end. An Objective: the ready PBIs and Bugs of all its repositories, within `deliver.parallel` per repository and `deliver.maxSessions` in all, each worker in the repository of its leaf. The step script names each action; the lead executes it through the host adapter.

## Usage

```
/deliver-lead <issue|M<nnn>|<owner>/<repo>#<nr>> [--retro]
/deliver-lead help
```

## Arguments and flags

- `<issue|M<nnn>>`: a PBI, Bug, Feature or Epic, or a milestone, of the repository of this checkout.
- `<owner>/<repo>#<nr>`: an Objective (its number alone when it is an issue of this repository). Gaps of its plan end the run before any start; a deferred Feature starts nothing. The config of this checkout holds for every repository, except `deliver.objectiveMember`, which each repository sets itself.
- `--retro`: run the retro at the end of a Feature, Epic or milestone run, whatever `deliver.retro` says (see Config).
- Every start creates and prints a new run id and goes on from what the tracker shows: a merged pull request of the issue is delivered, without an open pull request the implementer starts, with one the reviewer, whatever `agent:*` label the issue has. A verdict of an earlier run is never used: an approved pull request that was not merged is reviewed once more.
- `help` (also `--help`, `-h`): print this text.

Hosts: poimen, Orca, plain Claude Code. On other hosts use the loop of `deliver`.

## Examples

```
/deliver-lead 42
/deliver-lead M001
/deliver-lead octo/app#7
/deliver-lead help
```

## Config

`.agents/config.json`: `deliver.base`, `deliver.tracker`, `deliver.harness`, `deliver.retro` (`off`, `milestone` (default) or `always`: `milestone` runs `retro --run <run folder> --post` after the release gate of a milestone run and posts on its Feature (`<!-- retro: <M> -->`), `always` also at the end of a Feature or Epic run, posted on it (`<!-- retro: #<nr> -->`, a rerun edits it); `off` ends a Feature or Epic run without a retro and a milestone run naming the retro command; the flag wins; the object `{ enabled, model }` of the `deliver` loop leaves the default), `deliver.parallel` (leaves of a tree in flight at once, default 1; in an Objective run per repository), `deliver.maxSessions` (leaves of an Objective run in flight in all its repositories, default 3), `deliver.objectiveMember` (read from `.agents/config.json` of each repository of an Objective at its base branch: `lead`, the default, or `loop`, one worker per ready Feature that runs `deliver-loop --feature` there and counts as one leaf in flight; another value is a usage error), `deliver.protectedPaths`, `deliver.mergeRisk`, `deliver.review.model` and `deliver.review.effort` (both ignored when `deliver.review.harness` differs from `deliver.harness`: the action names no harness), and `models`. `AGENT_EVENTS_DIR` sets where the events of a run are written.

## See also

- `deliver`: one issue as one pull request, and the loop
- `host-poimen`, `host-orca`, `host-claude-code`: the host adapters
