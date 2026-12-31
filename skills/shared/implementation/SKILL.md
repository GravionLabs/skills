---
name: implementation
description: 'Rules for code changes: every change ships with tests, dispatches to <lang>-implementation. Use for implement, write code, add feature, test requests.'
metadata:
  requires: lessons
---

How to work on a change. The repository's `AGENTS.md` may say otherwise and then holds; the limits are in `## Project deviations`.

## Golden rule

Every implementation change MUST include tests. No test = no commit.

## Good tests

Before writing or changing a test, read `references/test-quality.md`. A test that counts work or guards a performance fix: read `references/performance-contracts.md` first.

## Design

Before a change that adds a file, a type or more than about 50 lines: read `references/design.md` and decide where the code belongs.

## Before commit

- [ ] Build passes when the stack compiles and compiled sources changed; targeted tests pass (test files of the changed paths and direct neighbours; unknown mapping: the fast/unit group, never the full suite). `scripts/Invoke-Tests.ps1 -Targeted -Files <files>` runs the configured command (`test` in `.agents/config.json`); a language without a targeted command: `<lang>-test` "Targeted run"
- [ ] Fast checks: every `checks` entry of `.agents/config.json` with `fast: true` runs before the targeted tests and after every fix
- [ ] Full suite and `gate` (`.agents/config.json`), end-to-end tests and release builds: not run in a session, CI is the full run. Exceptions: no checks on pull requests, a change of the gate itself, or a person asks. Then once at the end: `scripts/Invoke-Gate.ps1` (without `gate`: the full suite; `references/gate.md`). Never `--no-verify`
- [ ] Never commit red. A red check: run the failed test here before the push. Repeat a failed test only to tell flaky from broken. No sleep loops to wait for something
- [ ] Every item of an Invariants section in the PBI or Bug body has a test that exercises it
- [ ] Changed files formatted and linted: `scripts/Format-Changed.ps1`, then the same with `-Lint`; a skipped tool is named in the report
- [ ] `governance.specMap` in `.agents/config.json`: spec and its WHEN/THEN scenarios updated with the code, new service gets a spec (`references/specs.md`; a capability spec: `references/spec-scenarios.md`)
- [ ] Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`), never `@main` or a commit SHA; third-party actions stay SHA-pinned where the repository requires it
- [ ] `AGENTS.md`: correct only a statement this change made wrong. No progress and no new rule in it

## Scratch files

Temporary files (repository copies, logs, downloads, helper scripts) go below `$TMPDIR`, never to a fixed `/tmp/<name>` path. A fixed template such as `mktemp -d /tmp/x.XXXX` ignores `TMPDIR`: use `mktemp -d "${TMPDIR:-/tmp}/scratch.XXXXXX"`, in PowerShell a new folder below `[IO.Path]::GetTempPath()`. Before you end, even after a failure, remove only what you created there.

## Background persistence

Before adding a mechanism that runs when the app does not (scheduled task, service, autostart, cron entry), read `references/no-background-persistence.md`: the only exception and its conditions.

## Project deviations

A convention stated in an `AGENTS.md` of the project, at the root or in a folder above the file, wins over the one of a `<lang>-implementation` or `<lang>-test` skill. Never switched off this way: security, correctness and the bar for tests.

## Language dispatch

- The caller lists the language skill files by path: no detection, read those of a language before its first edit.
- No list: Run `detect-techstack`, then load each `<lang>-implementation` and `<lang>-test` skill from the report. A listed skill that is not installed: report it as `detect-techstack` says and continue with these rules.

## Lessons

After the dispatch, from the project root: `pwsh <skill-dir>/scripts/Get-Lessons.ps1 -Role implement -Lang <langs>` (`-Role fix` when the caller says so), `<langs>` the languages of the `detect-techstack` report (with a list: of the skills you read, `ng` as `ts`), comma-separated; `<skill-dir>` is the folder of the installed `lessons` skill. Use the output as `lessons` `## Use` says; `lessons` not installed: continue without a note.
