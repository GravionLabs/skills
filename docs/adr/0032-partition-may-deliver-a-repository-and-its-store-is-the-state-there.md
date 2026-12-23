# ADR 0032: partition may deliver a repository, and its store is the state there

- Status: Proposed
- Date: 2026-12-23
- Issues: #1981
- Amends: [ADR 0029](0029-a-small-deliver-loop-three-states-one-budget-github-as-the-only-state.md), the rule "GitHub is the only state", for repositories delivered by partition

## Context

[partition](https://github.com/GravionLabs/partition) delivers ready issues with the agents of several machines. A dispatcher holds the state of every item in its store and mirrors it to GitHub. ADR 0029 says GitHub is the only state of a delivery.

partition moved from study to operation on 2026-12-22 ([its ADR 0005](https://github.com/GravionLabs/partition/blob/release/next/docs/adr/0005-go-the-dispatcher-moves-from-study-to-operation.md)): 79 items merged on one day with two machines, no double take. That ADR allows further real repositories only after an ADR here, because of the rule above.

Two gaps of that day are open (GravionLabs/partition#40): the owner's GitHub quota per hour is not measured, and a lost lease was seen in tests only. The owner gave the go for further repositories on 2026-12-23 with both gaps known. GravionLabs/poimen is the first one: public, with users, and with a release pull request that a person merges.

## Decision

A repository is delivered by `deliver-loop` or by partition. For one that partition delivers:

- **State.** The store of partition is the state of an item. Labels and comments on GitHub are a mirror. ADR 0029 stays as it is for `deliver-loop`.
- **Who delivers what.** partition takes an issue only with the label `agent:auto` and a valid ready mark. `deliver-loop` is not started for an issue with that label. Nothing enforces this in the loop yet; who starts it checks.
- **Acceptance.** `ready` stays the acceptance and only the owner sets it (ADR 0022). `agent:auto` alone accepts nothing.
- **Merge.** partition merges only into `release/next` and only the commit its own review approved. The release pull request into `main` stays with a person.
- **Not for partition.** Issues with `interactive` or `needs-decision`, and fixes of a vulnerability that is not published.
- **Adding a repository** is the owner's decision, recorded in the configuration of the dispatcher. It needs no further ADR.

The owner goes back to `deliver-loop` for a repository by removing it from that configuration. An item in work then has its branch and pull request on GitHub, and the loop goes on from there. The decision is looked at again when a double take happens or partition brings the owner's quota to 2,500 used requests in an hour.

## Consequences

- Both machines work on one repository without a split by hand.
- Two ways of delivery exist side by side, and the reader of an issue needs its label to know which one applies.
- When the dispatcher or its database is down, the repositories it delivers stand still until it is back or the owner changes them to the loop.
- partition listens only in the home LAN and is started by hand, so nothing is delivered while it is off.

## Alternatives

- **Wait for the two measurements of GravionLabs/partition#40.** Not chosen: the owner accepts the gaps, and more real work gives the figures sooner.
- **Replace `deliver-loop` by partition everywhere.** Not chosen: the loop needs no server and works for a single person on one machine.
- **Make GitHub the state of partition too.** Rejected: leases and the order of events cannot be kept in labels.
