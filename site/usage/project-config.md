# Project config (.agents/config.json)

`.agents/config.json` is the one committed project configuration that the GravionLabs skills read. Config only: runtime state never lives in `.agents/`. A JSON schema ships with the `implementation` skill (`schema/config.schema.json`); a typo in a top-level key is an error.

## Format override

By default `Format-Changed.ps1 -Language <lang>` (in `scripts/` of the `implementation` skill) runs the built-in commands of `ts`, `ng`, `py`, `dotnet`, `rust` and `go` (listed by `-WhatIf`). The `format` key replaces these commands per language, for example to use JetBrains tools.

## Deliver

The `deliver` loop reads these keys of `deliver`, all optional; the command-line flag of the same name wins. See [deliver issues](../guides/deliver.md#settings).

- `base`: the base branch of the pull requests, default `release/next` with `--milestone`, else the default branch.
- `tracker`: the tracker, `scripts/tracker/<name>.mts` in the `deliver` skill, default `github`.
- `harness`: the agent CLI, `claude` (default) or `copilot`. A name only: a command from the repository would let a change decide what the loop runs.
- `requireReady`: `true` lets `next-issue`, the loop and the dry-run plan start only leaves whose ready mark verifies (label `ready` and a marker with the hash of the current body, set by `planner refine`). Every other open leaf waits as `not ready`, or as `not ready: changed since its acceptance` when its body changed after the mark. Default `false`: the mark is not read.
- `handoverMinutes`: how long the loop waits for handed-over pull requests to be merged when nothing else can start (default 120; `0` ends the run at once with exit 3). `--handover-minutes` wins.
- `waitMinutes`: how long a run waits for the blockers of open leaves (`blocked-by`, `Requires:`, not ready) to close, reading the tracker every 60 s (default 120; `0` ends the run at once). Leaves held by `needs-decision` or `interactive` alone do not keep it waiting. `--wait-minutes` wins.
- `parallel`: how many role sessions (implementer, review, repair) the loop runs at once per repository (per base branch), each issue in its own worktree (default 3; `1`: one issue after the other). The ready issues are read again whenever one is merged, set aside or handed over, so an issue starts once its blocker is merged. Merges stay one at a time per base branch; a pull request that conflicts after another merge gets a fix round and is reviewed again. `--parallel` wins.
- `maxSessions`: the most role sessions an Objective run runs at once across all its repositories (default 3); each repository also stays within `parallel`. A run of one repository ignores it. `--max-sessions` wins.
- `workerEnv`: an object of environment variables (`{ "NAME": "value" }`) that every worker session of `deliver-loop` gets, implementer and reviewer. `DELIVER_*`, `GH_*` and `GITHUB_*` would change the gates and are refused with exit 64 before any session starts. For a Rust repository set `{ "RUSTC_WRAPPER": "sccache" }` (sccache installed): the worktrees share one compile cache. Do not share `CARGO_TARGET_DIR`: cargo locks the target directory, so parallel sessions wait for each other. pnpm needs no setting: its store is shared by every worktree of the user by default; `pnpm store path` shows it.
- `review`: the review session of the loop. `model`, `harness` `claude` or `copilot` (`--review-harness` wins), `effort` (the reasoning effort of that harness). Default: the implementer's harness and the model of the role `review` ([models](#models)). Unknown keys are ignored with a warning.
- `retro`: the retro session after a milestone. `enabled` (default `false`, #1456: set `true` to run it; `--no-retro` turns it off), `model` (default the model of the role `retro`, [models](#models)). It runs on the review harness. Unknown keys are ignored with a warning.
- `noChecks`: `true` states that the repository has no CI (default `false`). A run then starts on a base without required checks (as `--allow-no-required-checks`), and a pull request on which no check reported merges after 90 s in the merge step. Without it such a pull request is never merged: the loop retries until the merge window ends and hands it over (`checks did not finish (no check reported yet)`), so a workflow that never starts lets nothing through. It is read from the config at the merge base of the pull request, never from its head: a pull request that sets it counts from the next one on. A failed read of the rulesets or the branch protection (network, server error, rate limit) is never "no required checks": the start of a run ends with its reason, the merge step retries.
- `protectedPaths`: a pull request that changes one of these paths is not merged by the loop. `dir/` is a directory at the root, anything else a file name anywhere. Default: `.github/`, `.agents/`, `.claude/`, `package.json`, `pnpm-workspace.yaml`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `Directory.Packages.props`. The list replaces the default; the default lives in `protected-paths.json` of the `deliver` skill, which `planner` reads too: it cuts a `.github/workflows/` change into its own PBI and checks the files of every PBI against the list (a hit whose file the Technical Notes do not name is not ready and not created; no label is needed).
- `mergeProtected`: `true` lets the loop merge a reviewed pull request with green checks whatever paths it changes: protected paths, also those a ready issue does not name, and `.github/workflows/` changes (#1728, ADR 0026). Default `false`. A pull request without a level in `## Risk` and changed files that cannot be read still go to the owner, and the review still runs on the strong tier for a protected path. Read at the merge base like `protectedPaths`. A session pushes a workflow change when the deliver App's installation grants `workflows`; without it, push such a branch with your own login, the loop then merges it.
- `verifierPaths`: files that decide whether a change passes. A pull request that changes one is reviewed on the strong tier whatever its risk level says, the reviewer is told to check whether the change weakens a check, and the pull request gets one comment that names the files; it is not handed over. Same entry rules as `protectedPaths`, plus `*` inside a file name. Default: `verifier-paths.json` of the `deliver` skill (the gate `check-changed.*`, ratchet scripts, ast-grep, linter, secret-scan and test runner configs, `tsconfig*.json`; baseline files are in `baselinePaths`). The list replaces the default and is read at the merge base; an invalid list means strong.
- `baselinePaths`: baseline and budget files. A pull request that adds one, or raises an entry or number in one, is reviewed on the strong tier whatever its risk level says, and the reviewer is asked whether the change accepts new violations; one that only lowers or deletes keeps the tier of its risk. Same entry rules as `verifierPaths`. Default: `baseline-paths.json` of the `deliver` skill (`*.baseline.json`, `*.baseline.txt`, `*-baseline.json`, `budget.json`, `scripts/ratchets/baselines/`). The list replaces the default and is read at the merge base; an invalid list means strong.
- `testPaths`: which files are tests. A pull request that changes source files and no test file is reviewed on the strong tier whatever its risk level says, and the reviewer is told which files; so is one that changes a test file after three fix rounds, with the question whether a test was weakened. `dir/` is a directory at any depth, anything else a file name anywhere, `*` matches inside a name, case counts. Default: `test-paths.json` of the `deliver` skill (`test/`, `tests/`, `__tests__/`, `*.test.*`, `*.spec.*`, `*_test.*`, `test_*`, `*Tests.cs`, `*.Tests/` and their variants). Source files are code files that are no tests, outside `docs/` and `site/`, and not `*.config.*` or dot files. The list replaces the default and is read at the merge base; an invalid list means strong.

```json
{ "deliver": { "base": "main", "protectedPaths": [".github/", ".agents/", "package.json"] } }
```

Other keys of `deliver` (`roles`, `loopThreshold`, `sessionTimeoutMinutes`) are ignored with one warning line; the session length is the flag `--session-minutes`. Coming from the PowerShell loop: [migrating](../guides/migrate-powershell-loop.md).

## Models

`models` says which model each role of a delivery run uses: a role maps to a tier, a tier to a model per harness. The key may stand in `~/.agents/config.json` (the user) and in the repository's `.agents/config.json`; per value the repository wins over the user, and a flag of the caller over both.

- `tiers.<harness>.{fast,standard,strong}`: the model, harness `claude` or `copilot`. Defaults: claude `haiku`, `sonnet`, `opus`; copilot `claude-haiku-5.5`, `claude-sonnet-5.5`, `claude-opus-5.5`. A model name is one token of letters, digits and `. _ : / -`, optionally with a suffix like `[1m]`: it ends up in a command line.
- `roles.<role>`: `fast`, `standard`, `strong` or `tier` (the tier of the issue); `review` also `risk`. Defaults: `orchestrator`, `triage` and `planner` `strong`; `review` `risk`; `implement` `tier`; `retro` and `release` `standard`.
- `secondReview.{harness,model}`: a pull request of risk level `high` gets a second review on this harness and model in every review round, next to the first. The round is `changes` when either reviewer says so, keeps every finding of both and marks a finding both raise as `consensus`; the review comment names both models. Without the key one review runs, and the run report says `second review: not configured` for a high-risk round.
- `reviewByRisk.{low,medium,high}`: the review tier per risk level when `review` is `risk`. Defaults: `fast`, `standard`, `strong`; a `low` review on the `fast` tier gets a light brief (criteria met, tests present).
- `effort.{fast,standard,strong}`: the reasoning effort of the implementer and fix sessions of a tier (`deliver-loop`). Default: `fast` `low`, the others the default of the harness. Values: claude `low`, `medium`, `high`, `xhigh`, `max`; copilot also `none` and `minimal`. The review takes `deliver.review.effort` instead.

```json
{
  "models": {
    "tiers": { "claude": { "strong": "claude-opus-5-5" } },
    "roles": { "retro": "fast" }
  }
}
```

The script `resolve-model.mts` of the `deliver` skill answers for one role:

```powershell
node <deliver-skill-dir>/scripts/resolve-model.mts review --harness copilot --json
```

`resolve-model <role> [--tier fast|standard|strong] [--risk low|medium|high] [--harness claude|copilot] [--json]` prints the model, or with `--json` the role, harness, tier, model, `effort` (role `implement`, absent when none) and the source of harness, tier and model (`flag`, `repository`, `user`, `default`). The harness is `claude` without `--harness`. `--tier` wins over the role's tier; a role mapped to `tier` without `--tier` uses `standard`. An unknown key under `models` is ignored with a warning; an unknown role, tier or harness, an invalid model name or tier in a file, an effort the harness does not know (role `implement`) and invalid JSON exit 64. `deliver-loop` picks each session's model this way (harness: the one of the session):

- Implementer: the role `implement` with the tier of the first `Tier: <tier> — <reason>` line of the issue body. No line or an unknown tier means `standard`. A role mapped to a fixed tier ignores the line.
- Review: `deliver.review.model`, else the role `review`.
  - `risk` (the default): the tier `reviewByRisk` names for the level of `## Risk` of the pull request; without a known level `high` is assumed (by default `strong`). A pull request that changes `.github/workflows/`, `.github/actions/` or a `CODEOWNERS` file is `high` whatever it states (#1757). It may run the implementer's model: the fresh session with its own brief is the independent review.
  - Risk floor: the review runs `strong` whatever the level and the mapping say when the diff against the base changes a protected path, more than 400 lines (added plus deleted), more than 15 files or more than 40,000 characters in added lines, or cannot be read. A file without diff text (binary or too large) counts as unreadable; a rename without a content change does not.
  - `step.mts` of `deliver` run by hand: its action names no harness, so with a `deliver.review.harness` other than `deliver.harness` it picks the review model for `deliver.harness` and ignores `deliver.review.model` and `deliver.review.effort`.
  - A fixed tier or `tier`: when it resolves to the implementer's model (the same name or Claude family), the review takes the next stronger tier; at `strong` it stays there.
- Retro: `deliver.retro.model`, else the role `retro`.

The start line of the run names the models, and every session in `results.jsonl` has `model` and `tier` (the tier of its role, also when a flag or setting names the model), and `effort` when one was passed; a review picked by risk also has `tierFrom` `risk` or `floor` (none when a flag or setting names the model). A wrong `models` setting ends the loop with exit 64 before the first session.

## Release test

`release.prerelease` is the command that cuts a release candidate, for example `gh workflow run release.yml --ref release/next -f prerelease=true`; without it step 9 of `deliver` cuts no RC and the `release-test` comment names `release/next` at its SHA. `release.test.gate` (default `false`): with `true`, `deliver` stops after posting the RC and `github-release finish` refuses while the `release-test` issue is open; with `false` the release PR opens beside the running RC test. See `references/release-review.md` of `deliver`.

`release.test.platforms` (for example `["macOS","Linux","Windows"]`) and `release.test.template` (path of the body template, for example `docs/manual-acceptance.md` or `.github/release-test.md`) make `/github-milestone create M<nnn>` and `insert M<nnn>` also create the `release-test` issue `[PBI] test: release candidate test of M<nnn> on <platforms>` (labels `pbi`, `release-test`, `interactive`; the template with `{milestone}` and `{platforms}` replaced plus a `Tier: interactive` line). `-NoReleaseTest` skips it; a milestone that already has a `release-test` issue gets no second one; without the key nothing is created.

For a desktop app (Tauri) the template says to install the RC next to the stable app: RC and beta builds have their own identifier `<identifier>.rc`, product name `<Name> RC`, own paths and no auto-update (`github-issue` `references/milestones.md`, "Release test").

## Governance

`governance` names where ADRs and specs live and which changes need them. It is read by `adr`, `github-issue`, `planner`, `implementation`, `code-review`, `deliver` and `detect-techstack`, and the CI checks `adr` and `spec` of GravionLabs/ci read the same names. How they work together: [ADRs and specs](governance.md). Without the key, `adr` works on request with `docs/adr` and no change is held to an ADR or spec rule.

- `adrDir`: ADR directory (default `docs/adr`).
- `adrPaths`: globs whose change needs an ADR (default `[]`).
- `specDir`: spec directory (default `docs/specs`).
- `specMap`: glob of source paths to the spec file that describes them.
- `specMode`: `warn` (default) or `require`.
- `skipLabels`: labels that waive the ADR rule (default `["skip-adr"]`).

```json
{
  "governance": {
    "adrDir": "docs/adr",
    "adrPaths": ["docker-compose.yml", "infra/**"],
    "specDir": "docs/specs",
    "specMap": {
      "apps/bff/**": "docs/specs/bff.md",
      "apps/business-backend/**": "docs/specs/business-backend.md",
      "apps/frontend/**": "docs/specs/frontend.md",
      "apps/frontend-canvas/**": "docs/specs/frontend.md",
      "apps/gateway/**": "docs/specs/gateway.md",
      "apps/realtime/**": "docs/specs/realtime.md"
    },
    "specMode": "warn",
    "skipLabels": ["skip-adr"]
  }
}
```

## Contracts

`contracts.paths` lists globs (`**` any depth, `*` within a segment) of the files that other parts depend on: the SPEC, schemas, fixtures, CLI help. After creating the PR (step 6) `deliver` runs `scripts/Test-ContractChange.ps1`, which compares `gh pr diff --name-only` with the globs. On a hit the PBI gets the label `contract-change` (created if missing) and the line `#<nr> pr: contract-change (<n> paths)` is printed. Without the key nothing changes.

```json
{
  "contracts": {
    "paths": ["SPEC.md", "schema/**", "test/fixtures/**", "docs/cli-help.txt"]
  }
}
```

## Schema

```json
{
  "$schema": "https://raw.githubusercontent.com/GravionLabs/skills/main/skills/shared/implementation/schema/config.schema.json",
  "format": {
    "dotnet": {
      "extensions": [".cs"],
      "format": "jb cleanupcode --include={files} MySolution.sln",
      "check": ["jb inspectcode MySolution.sln --include={files} --output=.agents/inspect.xml"]
    }
  }
}
```

- `deliver`: `{ "base": "main" }`, see above.
- `format`: `false` skips every format and check call (`skipped: disabled`, exit 0), or a map keyed by language (`ts`, `ng`, `py`, `dotnet`, ...), as passed with `-Language` by the language skill (`js` without an entry of its own uses the `ts` entry, here and in `lint`). No `format` key keeps the defaults.
- `extensions`: files to keep (optional; absent needs `-Extensions` on the call).
- `format` (entry): command for the format step; `check`: command for the read-only check (what CI or the caller runs). Each is a string or an array run in order; the first non-zero exit stops. `{files}` is replaced by the changed files, repo-relative, one argument each; inside a token (`--include={files}`) the files are joined by `;`.

- `lint`: `false` skips every lint call (`skipped: disabled`), or a map keyed by language. An entry has `command` (string or array, run in order, `{files}` as for `format`; a command without `{files}` runs as it is) and optional `extensions` (absent: those of the built-in default). No `lint` key keeps the per-language default (`references/lint.md` of the `implementation` skill): eslint or biome lint (ts, ng), `ruff check` (py), `dotnet format analyzers` (dotnet), `cargo clippy` (rust), `golangci-lint` (go). `Format-Changed.ps1 -Lint` runs it on the changed files; `code-review` reports the findings.

```json
{
  "lint": {
    "dotnet": {
      "extensions": [".cs"],
      "command": "jb inspectcode MySolution.sln --no-build --include={files} -o=obj/inspect.sarif"
    }
  }
}
```

- `checks`: a list of cheap static repository checks (ratchets that measure line counts, test patterns or doc paths in seconds). An entry has `command` (string or array, run in order), optional `name` and `fast` (`true`: `implementation` runs it before the targeted tests and after every fix; without `fast` the entry is only listed). A red fast check is fixed and rerun on its own, before any test. The full suite then runs once per pull request and again after a fix round only when the fix touched code outside the files the fast checks and targeted tests cover. `deliver` workers follow the same rule.

```json
{ "checks": [{ "name": "ratchets", "command": "pnpm ratchets", "fast": true }] }
```

- `gate`: the command of the gate `check:changed` (a string), or `false` for no gate. It formats, lints, typechecks and tests the changed files and runs the ratchets; a pass is cached. Convention, output rules and the commands for .NET, Rust and Python: `references/gate.md` of the `implementation` skill; the `AGENTS.md` wording: `templates/agents-checks.md`.

```json
{ "gate": "pnpm check:changed" }
```

- `test`: `false` skips every test run (`skipped: disabled`), or a map keyed by language. An entry has `command` (string or array, run in order, the first non-zero exit stops) and optional `targeted` (one string with `{files}`, the test files of a commit's changed paths). Precedence: this key, then `scripts.test` of `package.json` (ts, ng), then the default of the detected tool (vitest `npx vitest run`, jest `npx jest`, `uv run pytest`, `cargo test`, `go test ./...`, `dotnet test`); without any of them the run fails instead of guessing. `Invoke-Tests.ps1` of the `implementation` skill runs it; `implementation` and the `<lang>-test` skills point to it.

```json
{
  "test": {
    "ts": { "command": "npx vitest run", "targeted": "npx vitest run {files}" }
  }
}
```

`/project-setup` (skill `project-setup`) writes the `format` and `lint` keys for you: it asks per detected language for the formatter and the linter and writes only the non-default choices. When ADR or spec folders exist without a `governance` key it also offers that key, with `adrPaths` and `specMap` proposed from the repo and `specMode: warn`; an existing key is shown and only changed on `merge` or `replace`. On request, per editor, it also writes the VS Code files `.vscode/settings.json` (format on save, default formatter per language), `extensions.json`, `tasks.json` (build, test) and `launch.json` (debug starts); an existing file is never changed, the missing entries are shown.

## Precedence

An entry for a language replaces all default commands of that language. With an entry the script runs once per mode with `-Language <lang>` only. It ignores `-Command`/`-Requires`, so a caller that runs the script several times repeats the override commands; keep them idempotent. The script prints a `notice:` on stderr when it runs commands from the file; the file is repo-controlled, review it like code. Languages without an entry keep their defaults; entries for other languages are ignored.

## Migrating from .agents/format.json

Earlier versions read the map directly from `.agents/format.json`. That file still works when `config.json` has no `format` key, with a deprecation notice on stderr. When both exist, `config.json` wins and the notice says so. Move the content under the `format` key and delete the old file.

## Errors

- A configured tool that is not installed is an error (exit 1), never a skip or fallback, even when no file changed.
- An entry without the `format` key (or `check` key in check mode) is an error; there is no fallback to the default command.
- Invalid JSON, an unknown top-level key or a `format` that is neither `false` nor a map is an error naming the file and key.

## Commit the file

`.agents/` also holds installed skills (`.agents/skills`). When the project ignores `.agents/`, ignore its content instead of the directory, so the exception works (`/skills-manage` prints a notice when `.gitignore` ignores `.agents/`):

```gitignore
.agents/*
!.agents/config.json
```

## JetBrains example (.NET)

Install the tools once:

```powershell
dotnet tool install -g JetBrains.ReSharper.GlobalTools
```

- Format: `jb cleanupcode --include={files} MySolution.sln`
- Check: `jb inspectcode MySolution.sln --include={files} --output=.agents/inspect.xml`. `cleanupcode` has no read-only mode: the variant below rewrites the working tree before `git diff --exit-code` fails, so use it only on a tree where that is acceptable (commit or stash first):

```json
{
  "format": {
    "dotnet": {
      "extensions": [".cs"],
      "format": "jb cleanupcode --include={files} MySolution.sln",
      "check": ["jb cleanupcode --include={files} MySolution.sln", "git diff --exit-code"]
    }
  }
}
```

See `references/format.md` of the `implementation` skill for the script parameters.
