# /deliver-lead

Leads delivery on a worker host. A PBI or Bug: an implementer worker, a reviewer worker, the gate scripts and the merge. A Feature, Epic or milestone: the leaf flow of each open PBI and Bug of its tree in `blocked-by` order, `deliver.parallel` at once, and for a milestone the release gate at the end. The step script names each action; the lead executes it through the host adapter.

## Usage

```
/deliver-lead <issue|M<nnn>>
/deliver-lead help
```

## Arguments and flags

- `<issue|M<nnn>>`: a PBI, Bug, Feature or Epic, or a milestone, of the repository of this checkout. Objectives are not covered.
- Every start creates and prints a new run id and goes on from what the tracker shows: a merged pull request of the issue is delivered, without an open pull request the implementer starts, with one the reviewer, whatever `agent:*` label the issue has. A verdict of an earlier run is never used: an approved pull request that was not merged is reviewed once more.
- `help` (also `--help`, `-h`): print this text.

Hosts: poimen, Orca, plain Claude Code. On other hosts use the loop of `deliver`.

## Examples

```
/deliver-lead 42
/deliver-lead M001
/deliver-lead help
```

## Config

`.agents/config.json`: `deliver.base`, `deliver.tracker`, `deliver.harness`, `deliver.parallel` (leaves of a tree in flight at once, default 1), `deliver.protectedPaths`, `deliver.mergeRisk`, `deliver.review.model` and `deliver.review.effort` (both ignored when `deliver.review.harness` differs from `deliver.harness`: the action names no harness), and `models`. `AGENT_EVENTS_DIR` sets where the events of a run are written.

## See also

- `deliver`: one issue as one pull request, and the loop
- `host-poimen`, `host-orca`, `host-claude-code`: the host adapters
