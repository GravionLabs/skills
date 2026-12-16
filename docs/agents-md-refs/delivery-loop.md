# `deliver-loop`

Traps and decisions of the loop (`skills/delivery/deliver/scripts/`). Command line, states, settings and ends: `references/loop.md` of `deliver`; each script's header says what it holds.

## Structure

- `deliver-loop.mts` only starts `loop/main.mts` and ends an old flag with exit 64 (#1772); its process test is in `deliver-loop-main.test.ts`.
- The old loop until #1774: `deliver-loop-old.mts` is its command line (`references/loop-old.md`); `runRepository` (`run-repository.mts`) holds it, split into `repository-*.mts` (#1457). Its tests start it through `loopScript` (`deliver/run-loop.ts`).
- No module-level mutable state in these, no function above 150 lines.
- `deliver-loop` is the one executor for an issue, a Feature, a milestone and an Objective. The lead skill and the Orca and Claude Code host adapters are gone (ADR 0023, #1461); do not bring them back.
- Scripts run on Node with type stripping, without a build and without npm dependencies in the installed skill.
- The driver and `process-host.mts` import nothing from `gates/`.

## Rules the code must keep

- `.agents/config.json` is read only through `project-config.mts` (#1650): no file is the defaults, an invalid one throws `ConfigError`, a gate answers `fail` and `deliver-loop`/`step` exit 64. `resolve-model.mts` (own layers) is the one exception; `project-config.test.ts` checks it.
- `holdLabel` (`objective.mts`) is the one rule of which label holds an item back; trackers and the Objective plan call it (#1397).
- Authors need `write` or `admin` (`write-access.mts`), for the ready mark too (#1570); the retro scripts keep the author association.
- The tracker contract is `tracker.mts`; the loop knows nothing else about GitHub. A tracker change needs the fake tracker of the tests.
- The agent CLI command line is built in `harness.mts`, never read from a repository.
- `scripts/loop/session.mts` (`runSession`, #1769) starts a session and checks its result; only `scripts/loop/harness/` names a harness (`deliver-session.test.ts`). A harness also turns its output into the readable lines of the console (`show`); `loop/output.mts` formats them (#1772).
- `deliverIssue` (`scripts/loop/issue.mts`, #1770) runs one issue to `merged` or `needs you` (ADR 0029). Its state comes from GitHub; only the approval is kept in memory, bound to the reviewed commit, and the merge carries that commit. Every session gets the model of its tier. Its GitHub calls are `scripts/loop/github.mts`: every call passes `ghCaller`, which owns the ETag cache (per route and token; only a 304 answers from it; a write drops what its route names, a merge also the issue its pull request closes), the headroom wait and the counts (#1792). Its one worktree per issue `scripts/loop/worktree.mts`; tests use the fakes of `deliver/issue-fakes.ts`.
- `scripts/loop/main.mts` (#1771) is the command line of the new loop (`references/loop.md`): selection `loop/select.mts`, `Requires:` and blockers `loop/requires.mts` (async twins of `objective.mts`). It decides from GitHub only, never from an event (`deliver@3`). `retro` reads those events: `deliver.head` of a review's `step.finished` and the `merge` step carry its merged audit (#1773). Of `.agents/config.json` it reads only `deliver.base` (`readConfiguredBase`) and `models`: an old key of a wrong type is no error. Its process test loads a fake world through `DELIVER_LOOP_FAKES` (`deliver/loop-fakes.mts`) and a fake `claude` on PATH.
- Models, tiers and effort: roles and defaults are in `resolve-model.mts`, `config.schema.json`, `references/loop.md` and `site/usage/project-config.md`; change all.
- `references/orchestration.md` role names are checked against the resolver (`orchestration.test.ts`).
- Events: a new field goes under `deliver` and into `schema/deliver-profile.schema.json`; a new reason of the loop gets its code in `reasonCode` (`events.mts`).
- The gates of the leaf flow are wrapped in `openStep` (`leaf-state.mts`) to emit `deliver.gate`: a new gate of `LeafGates` is wrapped there too. `calls` is counted in the run folder, since a repeated word writes no event (#1654).
- Worktree removal never deletes uncommitted or unpushed work.

## Tests

`test/skills/delivery/deliver*.test.ts`, fake tracker and harness in `deliver/`, shared runner `deliver/run-loop.ts`: it passes `--parallel 1` unless a case asks.
