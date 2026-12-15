# Gate scripts

Every mechanical check of delivery is a script in `scripts/gates/` that every executor calls (ADR 0012). `result.mts` holds the contract: a script wraps its body in `gateMain(fn)` and returns `{result, reason, evidence}`; a wrong argument throws `UsageError`, any other error becomes `fail`; stdout holds only the one JSON line, diagnostics go to stderr. A TypeScript executor calls `runGate(script, args, {cwd, env})` or `readResult(stdout, exitCode)`. No JSON, an unknown word or a word that does not match the exit code counts as `fail`.

Workers share the executor's OS user and login (ADR 0013): a pull request comment is no approval, the `--verdict` of `merge-approved` is a verdict file of the executor's own review round, unchanged since its `step.finished` (`--verdict-sha256`), and the risk level is read from `## Risk`, never from a mark (ADR 0018).

## Result

| `result` | Exit | Meaning                                          | The executor                     |
| :------- | :--- | :----------------------------------------------- | :------------------------------- |
| `pass`   | 0    | the check holds                                  | goes on                          |
| `fail`   | 1    | the check failed                                 | sets the issue aside, attention  |
| `usage`  | 64   | wrong arguments or config                        | stops and reports, never retries |
| `retry`  | 75   | not yet: checks pending, not mergeable yet       | backs off, runs it again         |
| `owner`  | 77   | the owner decides: protected path, risk, release | hands over, never merges         |

## Scripts

| Script             | Input                                                | Words                                                                                                    | Who acts                 |
| :----------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :----------------------- |
| `verify-verdict`   | `<file> <pr> [--head]`                               | `pass` approve at the reviewed head; `fail` changes, bad file, other head                                | review step              |
| `guard`            | `<pr> [--head] [--paths-only]`                       | `owner` protected path, no risk level, unreadable; `pass`                                                | leaf flow, merge         |
| `merge-approved`   | `<pr> <sha> --verdict <file> --verdict-sha256 <hex>` | `pass` merged; `retry` checks pending, queued; `owner`; `fail` closed, conflict, red, removed            | merge step               |
| `merge-base`       | `<issue> [--base]`                                   | `pass` base in evidence; `usage`; `fail` unreadable                                                      | start                    |
| `merged-meanwhile` | `<workspace> --base --issue [--run]`                 | `pass` with commits and files; `retry` fetch failed                                                      | before the implementer   |
| `stage`            | `get\|set <issue> <stage>`                           | `pass`; `retry` rate limit; `fail`                                                                       | loop (`agent:handover`)  |
| `app-token`        | `<owner>/<name> --out <file>`                        | `pass` token in file; `retry` 5xx; `fail` 401, 404; `usage`                                              | loop, per repository     |
| `limits`           | `<run> <issue> <kind> [<step>]`                      | `pass` below the limit; `owner` reached; `usage`                                                         | before a counted session |
| `release-gate`     | `<o/r> --milestone --base`                           | `retry` open, publishing; `fail`; `owner`; `pass`                                                        | release step             |
| `next-issue`       | `<issue\|milestone> [--trust-authors]`               | `pass` with `issue` or `null` and `waiting`; `usage`                                                     | frontier                 |
| `objective-plan`   | `<o>/<r>#<nr>`                                       | `pass` plan; `usage`; `fail`                                                                             | `--objective --dry-run`  |
| `objective-next`   | `[--owner] [--repo]`                                 | `pass` `current`; `fail` none ready                                                                      | bare `--objective`       |
| `project-gate`     | in-process: pull request, merge base                 | `pass` green or no gate (`skipped`); `fail` red, `timeout`, invalid config; `retry` no worktree, stopped | before each review round |

Details that matter for a caller:

- `verify-verdict`: evidence `findings`, `unmet` for `changes`; `reviewedHead`, `prHead` for another head.
- `guard`: the level is the `Level:` of `## Risk`, at least the issue's (`judgeRisk`), and `high` when the changed files hold a workflow, composite action or `CODEOWNERS` (#1757); no known level is `owner`, a known one hands nothing over (#1459). `protectedPaths` comes from `.agents/config.json` at the merge base. A ready issue (#1427) is merged within its plan: a protected path its Technical Notes name passes, an unnamed one or `.github/workflows/` is `owner`; the pass carries `ready` and `raised`. The loop calls `guardCheck` in-process.
- `merge-approved`: one attempt, only of `<sha>`, no lock, no wait: call it under the merge lock and back off on `retry`. The verdict file must name `<sha>` as `head`, and its SHA-256 must equal `--verdict-sha256`, the hash the `step.finished` of the review round recorded (`verdictSha256`, ADR 0013): a file changed after the round (`the verdict file changed after the review round`) or a call without the hash (`no recorded hash of the verdict file`) is `owner`, unmerged. No reported check is `retry` (`no check reported yet`); `--unreported-ok` (the executor waited) merges it only when `deliver.noChecks` is `true` in `.agents/config.json` at the merge base, never at the head. A failed read of the rulesets or the classic branch protection (network, 5xx, rate limit) is `retry` with the error and read again on the next attempt; a 404 or another 403 means none. `owner` also for a base that changed since it was read; a push after the read is refused by the tracker. The loop calls `mergeApproved` in-process. A base with a `merge_queue` rule: the commit is added to the queue instead of merged, `retry` with reason `in the merge queue` (evidence `queued`). Pass `--queued` from then on: merged is `pass`, out of the queue is `fail` with `merge queue removed the pull request: <reason>` (evidence `removed`, `cause`: `checks`, `conflict` or `other`), and nothing is added again. Without `--queued` an entry of an earlier run is `retry` too.
- `project-gate` (`gate` in `deliver.gate`, #1652): the `gate` command of `.agents/config.json` at the merge base, run in `.worktrees/wt-<nr>-gate` at the pushed head with `DELIVER_BASE`, after the install its lockfile names (pnpm, npm, yarn); install and command together have 15 minutes. A red `fail` carries `output` (the tail of the failed step), `step`, `code`, `command`; the leaf flow starts a fix round with it. The install and the command get a session's environment without `HIDDEN_ENV` (`worker-env.mts`: no way to mint an App token) plus `deliver.workerEnv`; the loop runs them without the repository lock, and a stop request kills them (`retry`, `stopped`). The worktree is removed after the run.
- `merge-base`: `--base`, else `main` for a Bug labeled `hotfix` (evidence `branch`, `backmerge`), else `deliver.base`, else `release/next`.
- `merged-meanwhile`: evidence `commits`, `files`, `file` (`<state dir>/<owner>/<repo>/<run>/<issue>.merged-meanwhile.md`, never committed).
- `app-token`: settings `DELIVER_APP_ID` and `DELIVER_APP_KEY_FILE` or `DELIVER_APP_KEY_COMMAND`; the file has mode 0600, the token is never printed; the mint asks for `workflows` and, on a 422 of an installation without it, once more without it (#1758); `usage` for half-set settings or a file inside a checkout.
- `limits`: kind `fix` (4 per issue and run: review findings; round 3 runs one tier above the issue, round 4 two, never above `strong`), `red` (2 per issue and run: a round for a red check without a review finding, no fix round), `update` (3 per issue and run: a conflict with the base or a removal from the merge queue, step `update-<n>`) or `retry` with a step (`implement`, `fix-<n>`, `review-<n>`; one per step); counts `step.started` events with `deliver.counted`.
- `release-gate`: first match; `evidence.retroDone` says whether the retro comment exists, run the retro only when `false`.
- `next-issue`: `--ignore-blockers` passes open `blocked-by` links and unmet `Requires:` lines with a warning on stderr.
- `next-issue`: with `deliver.requireReady` only a leaf with a valid ready mark is ready, the others wait as `not ready`.
