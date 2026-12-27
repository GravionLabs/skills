# Gate: `check:changed`

One command checks the change of a branch. CI runs it on the pull request; a session leaves it to CI (`## Use`). Its name is `check:changed` in every repository; the `gate` key of `.agents/config.json` records the command line (string) or `false` (no gate).

## Three forms

| Form                                 | When                                                                                                                  | What runs                                                                            |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| Session                              | only in the exceptions of `## Use`, once, when the work is done                                                       | what the change needs here (below); CI runs the rest                                 |
| Pull request into the release branch | CI, on every push to it                                                                                               | what the change reaches: the changed packages and every package that depends on them |
| Everything                           | after the merge into the release branch and before a release (pull request into `main`, release workflow, manual run) | every check, without a selection                                                     |

## Rules of a selection

A selection that is too narrow skips checks without a sign, so in doubt everything runs. They hold for a selection by package and for every selection in CI. `templates/check-changed.mts` selects by import and is for a session only: a repository that uses it runs everything in CI.

- A path that no rule and no package covers runs everything.
- A missing base (none given, not fetched, no common commit) runs everything.
- A change of the lockfile, of the workflows or of the selection itself (script and rules) runs everything.
- CI takes the selection and its rules from the base commit, so a change cannot narrow its own checks. A base without them runs everything.
- Everything runs after the merge into the release branch and before a release.
- A required check always reports: no `paths:` filter on the workflow and no `if:` that skips the job; a small selection is a short run of the same job.
- The output names what is left out and why, also on success.

## What it runs

In this order, on the files changed against the base only (a selection by package runs the package scripts instead, see "Form per stack"):

1. Format check (no write).
2. Lint.
3. Typecheck or build.
4. The tests that import the change (not the full suite).
5. The ratchets of the `checks` key of `.agents/config.json`.

## Output rules

- A failure is printed in full (tool output, not a summary), per step.
- Success prints nothing, apart from what a selection leaves out and why.
- Exit code: 0 all steps passed, non-zero otherwise. The first failing step does not hide the later ones when they are cheap; the exit code is non-zero if any failed.

## Pass cache

`templates/check-changed.mts` caches a pass (`templates/check-workspace.mts` has no cache): the key is the hash of the changed files, the names of deleted files, the base commit, the merge base and the step list. An unchanged tree is not checked again. Any edit, a deletion, a merge of the base or another base invalidates it.

## Options and limits

- `--base=<ref>`: the ref the changed files are computed against. Default: the base of the pull request; stacked work passes the parent branch.
- Worker limit: `min(4, cores / 2)` parallel processes; `GATE_MAX_WORKERS` overrides it.

## Use

- A session does not run it: it runs the targeted tests, the fast `checks`, format and lint of the changed files, and the checks of the pull request are the one run of the gate. The same run in several sessions of one machine at the same time overloads it.
- Exceptions: no workflow runs on pull requests, the change is about the gate or its tests, `deliver.localFullSuite: true` in `.agents/config.json`, or a person asks. Then once when the work is done, never two at the same time on a machine.
- `scripts/Invoke-Gate.ps1` reads the `gate` key, runs the command in the repository root, prints its output and returns its exit code; without `gate` it prints `skipped: no gate configured` and exits 0; `-WhatIf` prints the command. Skills call it instead of parsing the config.
- Never commit with `--no-verify`.
- Run it in the foreground with a timeout; a timeout is a failure, not a pass.

## Form per stack

- TypeScript: copy `templates/check-changed.mts` to the repository's own scripts folder (Node >= 22.18), wired as `pnpm check:changed`. It runs the steps above with oxfmt/biome/prettier, oxlint/biome/eslint, `tsc --noEmit`, `vitest related` (jest `--findRelatedTests`) with `--maxWorkers`, then the `checks` entries; a tool that `package.json` lists (or whose config file exists) but `node_modules/.bin` lacks fails its step and names the install command, a step for which the repository names no tool is not applicable; the marked `repository-settings` block holds the type-check command and the mapping of a non-script file to tests, everything else stays equal to the template; success is one line, a failed step prints its full output only. A pass is cached under `<git-common-dir>/check-changed/` (key: content of the changed files, names of deleted files, base commit, merge base, step list; a hit prints `cached pass`); `--base=<ref>` sets the base (default: `$DELIVER_BASE`, which the loop sets, else `deliver.base` of `.agents/config.json`, else `origin/release/next` when it exists, else `origin/HEAD`; the gate asks no server), `--no-cache` ignores the cache.
- pnpm workspace selected by package: copy `templates/check-workspace.mts` and `templates/changed-paths.json` to `scripts/` and wire `"check:changed": "node scripts/check-workspace.mts --local"`. See "pnpm workspace".
- Other stacks get no script from these skills; wire the commands below as a repository script, a `just` recipe or a `cargo` alias named `check:changed`.

| Language   | Format                              | Lint                                                                                                     | Typecheck / build                              | Tests                    |
| :--------- | :---------------------------------- | :------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :----------------------- |
| TypeScript | `oxfmt --check`                     | `oxlint`                                                                                                 | `tsc --noEmit`                                 | `vitest related --run`   |
| Angular    | `oxfmt --check`                     | `oxlint`, `eslint` on `.html` and `.ts` (inline templates)                                               | `tsc --noEmit`                                 | `vitest related --run`   |
| .NET       | `dotnet format --verify-no-changes` | `dotnet format analyzers --verify-no-changes`                                                            | `dotnet build --no-restore`                    | `dotnet test --no-build` |
| Rust       | `cargo fmt --check`                 | `cargo clippy --all-targets --all-features -- -D warnings`, `cargo deny check` (when `deny.toml` exists) | `cargo check` (clippy compiles)                | `cargo test`             |
| Python     | `ruff format --check`               | `ruff check`                                                                                             | `pyright` or `mypy`                            | `pytest`                 |
| Go         | `gofmt -l .`                        | `golangci-lint run`                                                                                      | `go build ./...`                               | `go test ./...`          |
| Kotlin     | `ktlint`                            | covered by the format check                                                                              | `./gradlew assembleDebug`                      | `./gradlew test`         |
| Swift      | `swift format lint --strict`        | covered by the format check                                                                              | `swift build` (iOS-only package: `xcodebuild`) | `swift test`             |

## Which template

| Repository                                                                                                                          | Choice                                            |
| :---------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| The whole gate takes a few minutes (about 4 or less)                                                                                | no selection: run everything, it cannot be narrow |
| One package, or a workspace whose tests import the sources they test, run by vitest or jest from the root                           | `templates/check-changed.mts`                     |
| pnpm workspace whose packages have their own `build`, `typecheck` and `test` scripts, use each other's build or the Angular builder | `templates/check-workspace.mts`                   |

`vitest related` follows imports only: it does not find the tests of a package tested through the Angular builder, and it does not follow the dependents of a package.

## pnpm workspace

`check-workspace.mts` maps each changed file to its package, adds every package that depends on it (through any of the four dependency fields, also under an alias or a `link:`, `file:` or relative path, and through a catalog entry or an override that is one of these; an override counts whatever range or parent limits it, and `$name` in it stands for that dependency of the root `package.json`) and runs the package scripts `build` (with the dependencies of the selected packages), `typecheck`, `test` and `e2e` where a package has them. The root scripts `format:check` and `lint` and the `checks` entries always run. `pnpm -r` does not run the scripts of the root package: a root `test` or `typecheck` that must run goes into `ALWAYS`. A new package takes part through its scripts.

| Form                                 | Command                                              |
| :----------------------------------- | :--------------------------------------------------- |
| Session                              | `node scripts/check-workspace.mts --local`           |
| Pull request into the release branch | `node scripts/check-workspace.mts --base=<base sha>` |
| Everything                           | `node scripts/check-workspace.mts --all`             |

A session tests the changed packages and those whose tests read a changed file; the tests of packages that are only reached are left to CI, and `e2e` runs only where the browser tests themselves changed.

`changed-paths.json`, beside the script, holds the paths outside the packages. Every entry has `paths` (a file or a folder ending in `/`; `*` stands for text within one segment) and `why`:

- `everything`: a change runs everything (shared configuration, toolchain versions). Lockfile, root `package.json`, `pnpm-workspace.yaml`, `.npmrc`, workflows, `.agents/config.json` and the selection are built in.
- `rules`: `changes` names packages (by folder) whose code or shipped files these are, so their dependents run too; `tests` names packages whose tests only read them. Without either, nothing runs for the path: search for readers before you write such a rule.
- `browserTests`: package folder to the folder of its browser tests.

```json
{ "paths": ["docs/"], "tests": ["apps/site"], "why": "the site is built from docs/" }
```

Rules the script does not understand (an unknown key, a package that does not exist, no reason, `**`) run everything, and so does a `workspace:` alias of no package or a `catalog:` specifier whose entry `pnpm config list` does not show (pnpm 9 shows none), an override `$name` without that dependency in the root `package.json`, and an `overrides` key in `pnpm-workspace.yaml` when `pnpm config list` shows no overrides (pnpm 10.5 shows none, 10.10 does). One limit: an override that points a dependency of an external package to a workspace package is not followed; write a rule or leave that package in every run. Settings of the repository (root scripts, steps, files of the selection) are in the marked `repository-settings` block.

In CI the job checks out with `fetch-depth: 0`, installs, and runs this step; it sets `SELECT` only for a pull request into the release branch and runs on `pull_request`, on `push` to `release/**` and from the release workflow:

```yaml
- name: gate
  env:
    BASE: ${{ github.event.pull_request.base.sha }}
    SELECT: ${{ github.event_name == 'pull_request' && github.base_ref == 'release/next' }}
  run: |
    selector="$RUNNER_TEMP/selector"
    mkdir -p "$selector"
    if [ "$SELECT" = true ] && git archive "$BASE" scripts | tar -x -C "$selector" &&
      [ -f "$selector/scripts/check-workspace.mts" ]; then
      node "$selector/scripts/check-workspace.mts" --base="$BASE"
    else
      node scripts/check-workspace.mts --all
    fi
```

## Command per stack

| Stack                           | Gate command          |
| :------------------------------ | :-------------------- |
| TypeScript, Angular             | `pnpm check:changed`  |
| .NET, Python, Go, Kotlin, Swift | `just check-changed`  |
| Rust                            | `cargo check-changed` |

Rust: after the migration of `allow` to `expect`, every suppression is an `#[expect(` and the lint-suppressions ratchet (`check-lint-suppressions-ratchet.mts`) counts them as it counts `#[allow(`.

## Claude Code Stop hook

For a repository without a workflow on pull requests: `templates/claude-gate-hook.json` is a `Stop` hook that runs the gate (through `scripts/Invoke-Gate.ps1`) when the agent stops. It replaces a husky pre-commit hook for agent sessions. `Stop`, not `PostToolUse`: the gate runs once when the work is done, not after every edit.

- A red gate exits with code 2 and prints the gate output to stderr; Claude Code feeds it back to the agent, which fixes it.
- The hook input carries `stop_hook_active`; when it is `true` the stop was already blocked once, so the hook exits 0 and does not block again (no endless loop).
- Without a `gate` key `Invoke-Gate.ps1` skips and the hook passes.

Merge it by hand into `.claude/settings.json`: add the `Stop` entry to the `hooks` object, keep existing `Stop` entries, and adjust the script path when the skill is installed elsewhere (global: `~/.claude/skills/implementation/scripts/Invoke-Gate.ps1`). `.claude/` is a protected path (`deliver` does not merge changes to it), so the merge is a manual step, never done by a skill or a delivery session.

Copilot CLI and OpenCode have no equivalent hook; there the agent runs the gate itself in such a repository.
