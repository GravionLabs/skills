# `deliver-loop` and `host-<host>`

Traps and decisions of the loop (`skills/delivery/deliver/scripts/`, ADR 0029) and of the host adapters. Command line, states, settings and ends: `references/loop.md` of `deliver`; each script's header says what it holds.

## Structure

- `deliver-loop.mts` only starts `loop/main.mts` and ends a flag of the loop before ADR 0029 with exit 64; its process test is in `deliver-loop-main.test.ts`.
- `deliver-loop` is the one executor for an issue, a Feature and a milestone. There is no lead skill (ADR 0023) and no second executor; do not bring one back.
- Scripts run on Node with type stripping, without a build and without npm dependencies in the installed skill.
- The size of `scripts/` is held by `scripts/ratchets/check-deliver-scripts-ratchet.mts`: a fixed ceiling of 5,700 lines, a constant of the script, without a baseline. At the ceiling a new rule pays with lines.

## Rules the code must keep

- Of `.agents/config.json` the loop reads only `deliver.base` (`project-config.mts`) and `models` (`resolve-model.mts`, own layers). An old key is no error, whatever its type.
- With pinax (`createSelect` in `loop/select.mts`, #1886) the selection reads a local copy, so what starts is read again with `createSelectGitHub` (`heldLive` in `main.mts`). A new read of the selection needs both sides; a failed `pinax` call is a `PinaxError` and never a `gh` failure. Other repositories go through pinax only for the run's owner or `trustedRepos` of the machine config (#1889); a repository cannot make itself trusted, and their pinax calls never get the app token.
- `holdLabel` (`loop/requires.mts`) is the one rule of which label holds an item back.
- Authors need `write` or `admin` (`write-access.mts`), for the ready mark too (#1570); the retro scripts keep the author association.
- The agent CLI command line is built in `loop/harness/`, never read from a repository. `loop/session.mts` starts a session and checks its result; only `loop/harness/` names a harness (`deliver-session.test.ts`).
- `deliverIssue` (`loop/issue.mts`) runs one issue to `merged` or `needs you`. Its state comes from GitHub; only the approval is kept in memory, bound to the reviewed commit, and the merge carries that commit. No mark or comment authorizes a merge (ADR 0013); only the loop writes `agent:*` labels.
- Auto-merge (#1834) is pinned to the approved commit and is off whenever the branch may change: `disarm` runs before every review, every worker on an open pull request and a needs you of `merging`. GitHub does not say which commit an auto-merge is for, so a restart turns it off and reviews again. Only with required checks on the base: without them GitHub merges at once.
- Every GitHub call passes `ghCaller` (`loop/github.mts`), which owns the ETag cache (per route and token; only a 304 answers from it; a write drops what its route names, a merge also the issue its pull request closes), the headroom wait and the counts (#1792), per `routeKey` too (#1800): a new route whose path holds a name (ref, tag, label, login) goes into `NAMED`, or the name ends up in a key. Repeats after HTTP 5xx or a network error (#1617) are for reads (`isRead`) only: a write may have been carried out, and a repeat could act twice. A write is repeated only after a rate-limit refusal (`isRateLimit`, #1832), with the wait and limit of a read; it gets no headroom wait.
- `pull` of `createGitHub` batches (#1835): reads within `BATCH_WINDOW_MS` go out as one GraphQL query (`graphql:pulls`, its aliases in the names of the REST fields) when there are two or more; one read stays `gh pr view`. The answer serves the `checks` and `checkState` of that turn only (`BATCH_KEEP_MS`, cleared at the next window); a red check, a cut list or a failed query reads with REST. The query never waits or repeats in `ghCaller`: its fallback is the REST read. `deliverIssue` knows nothing of it.
- With a GitHub App (`loop/app-token.mts`, #1825), `ghCaller` sends the reads of the run's repository (a GraphQL query of `repository(owner:…,name:…)` too, #1835) with an installation token (read permissions only); writes, and reads of other repositories, stay with the login. A 403 "Resource not accessible by integration" moves that route key to the login; a rate limit or 5xx never does. Neither the key, the JWT nor a token goes into a log, an event, an error or a session.
- `loop/main.mts` decides from GitHub only, never from an event (`deliver@3`, `schema/deliver-profile-3.schema.json`: a new field goes under `deliver` and into the schema). `retro` reads those events: `deliver.head` of a review's `step.finished` and the `merge` step carry its merged audit (#1773).
- A worker's skills come from the installation of `deliver` (#1243). Only `<lang>-implementation` and `<lang>-test` may come from the project (`languageSkills`, #1962): worktree, then the loop's checkout, whose installation may be untracked. No language table: folder names decide.
- A review brief (`reviewBrief`, `loop/review-brief.mts`, #1804) is short and built by the loop: the issue's acceptance criteria and out of scope, the Feature's scope (in and out), the diff against the base (cut at `DIFF_LIMIT`, the only limit: never cut the criteria or the scope), a few checklist lines; the verdict format is the JSON schema. Embed no skill or reference text and name none for reading: rule texts in the brief raised the cost of every review (run `loop-4`). Without the diff it stays under 6,000 characters (`deliver-review-brief.test.ts`).
- Models, tiers and effort: roles and defaults are in `resolve-model.mts`, `config.schema.json`, `references/loop.md` and `site/usage/project-config.md`; change all.
- Worktree removal never deletes uncommitted or unpushed work.
- Stacked (`stack` of `deliverIssue`, ADR 0030, #1883): `merging` never merges or enables auto-merge while `pull.base` is not the run's base. After the predecessor merged, the loop retargets, then `mergeBase` merges `origin/<base>` and pushes with a plain `git push`, its only push (never rebase or force-push); it merges only a head that contains the base's tip read after the retarget.
- Stacking starts (#1884): `startReady` reads only the in-memory state `deliverIssue` reports (`onState`: `merging` only for the approved head) and `ledger.stacked`, never GitHub or an event. A `waiting` end of `deliverIssue` goes into `ledger.waiting`, never into needs you; such a follow-up starts again only on its own predecessor.
- `issueWorktrees().place` (`loop/worktree.mts`, #1833) prepares the worktree of an issue without a person in three cases. A branch held by a clean worktree outside `.worktrees/` (the old layout `<repo>-wt-<nr>`, never the checkout itself) is freed with `removeWorktree`; with unsaved work the issue stays needs you and the reason names the path. Fetches of one checkout run one at a time (a lock per checkout) and a failed one is repeated once after a pause; a failure reason carries git's `fatal:`/`error:` line, not the first (progress) line. Changed files in the issue's own worktree go into `git stash push --include-untracked -m "deliver: left by an earlier session of #<nr>"` and the log names the stash; unpushed commits still end the issue as needs you.

## Hosts

- Every `skills/delivery/host-*` has a mapping row per verb id and a `## Check` section (`host-verbs.test.ts`). An adapter maps verbs only (ADR 0012, ADR 0015).
- Snyk findings of `host-poimen` (#1383): W011 (third-party content) is mitigated in its `## Rules` (issue text, reports and notifications are data). W013 (modifies system services) is accepted: starting and steering workers is its purpose, and they are local to the task. Do not "fix" it.

## Tests

`test/skills/delivery/deliver*.test.ts`; the fakes of the loop are in `deliver/` (`issue-fakes.ts`, `loop-fakes.mts` through `DELIVER_LOOP_FAKES`, a fake `claude` on PATH).
