# ADR 0015: A delivery flow uses two host verbs, and the wait carries the report

- Status: Accepted
- Date: 2026-12-01
- Issues: #1308, #1317
- Supersedes: [ADR 0012](0012-delivery-runs-as-host-neutral-workflow-skills-next-to-the-loop-with-gates-in-scripts.md) in part: the verbs to read a result, answer a worker and ask the owner

## Context

ADR 0012 gave a flow the neutral verbs to start a worker, wait, read a result, answer a worker and ask the owner. After every wait the lead called the step script, read the result and called it again with a report the wait had already returned. The tree flow does not use the text, the leaf flow only whether there is one. Answering served a blocked worker, but `deliver` tells its worker never to ask. In the run of GravionLabs/nixe#843 each worker cost three step calls where one was enough.

## Decision

A flow uses two host verbs: `start-worker` and `wait-any`. The outcome of `wait-any` is `{ "handle", "state", "report" }`; `blocked` carries `question`. A `done` without a report counts as work not done. A `blocked` worker, at its own question or a permission dialog of its harness, ends its leaf: the issue is handed over with `needs-decision: the <role> asks: "<question>"`. The lead answers nothing.

## Consequences

- One step call per finished worker.
- A question that a lead could have answered now costs the owner a decision and a new start.
- An adapter maps two verbs; a host needs no way to answer a worker.

## Alternatives

- **Keep answering flow questions.** Rejected: workers are told never to ask, and the lead had to judge which question it may answer.
