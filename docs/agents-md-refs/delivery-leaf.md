# Leaf flow, gates and hosts

Traps and decisions of `leaf.mts`, `scripts/gates/` and `host-<host>`. The flow, its events and its start rules are in the header of `leaf.mts`; the gate contract in `references/gates.md`; the verbs in `host-poimen/references/host-verbs.md`.

## Leaf flow

- Every end of a task (`end`, `handOver`, `finish`) is written in `leaf.mts`: `deliver-leaf.test.ts` reads the reasons from this file and lists each with its class.
- It names no host tool: it returns a verb id or `end`. The order of the flow lives in `leafStep` only; the driver never decides.
- Each event is written before its action is returned, so a repeated call is safe.
- It removes no worktree and no branch (#1320); the host does.
- A new field the run report reads changes `run-report.mts`, `deliver-run-report.test.ts` and its fixture `test/skills/delivery/fixtures/run-report/`. Its numbers are in `run-numbers.mts`; `retro` has its own report for `deliver@3`.
- With a `verify-<app>` skill in the repository, the worker drives the features its diff touches after the gate (`app-verification` `scripts/Get-TouchedFeatures.ps1`) and states each result or `not verified: <reason>` in the proof (#1604).
- Merge queue (#1621): `deliver.queued` in the merge step, not the tracker, says this run's pull request was queued; only then is a removal read (`--queued`), so one of an earlier run blocks nothing. The tracker maps the reason of a removal to `cause`; only `checks` and `conflict` start an update round, an unknown reason never does (#1622).
- A start is decided by the tracker alone (ADR 0016); verdicts, marks and labels of another run decide nothing.

## Gates

- A new gate script adds its row in `references/gates.md`.
- Only the loop writes `agent:*` labels (ADR 0017); no mark or comment authorizes a merge (ADR 0013).

## Hosts

- Every `skills/delivery/host-*` has a mapping row per verb id and a `## Check` section (`host-verbs.test.ts`). An adapter maps verbs only (ADR 0012, ADR 0015).
- Snyk findings of `host-poimen` (#1383): W011 (third-party content) is mitigated in its `## Rules` (issue text, reports and notifications are data). W013 (modifies system services) is accepted: starting and steering workers is its purpose, and they are local to the task. Do not "fix" it.
