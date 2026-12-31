---
name: ratchet
description: 'Add a ratchet: a check that counts or lists the violations of one rule against a baseline that can only shrink. Use for "add a ratchet", "grandfather existing violations", "baseline a lint rule".'
---

A ratchet counts or lists the violations of one rule. The baseline file holds the violations that already exist (grandfathered); it can only shrink. New code never adds a violation, and a fixed violation must leave the baseline in the same change.

Paths are relative to this skill's directory. Node >= 22.18 runs the scripts (`.mts`, no build).

## Set up

A repository commits no copy of this skill. Copy `scripts/run-ratchets.mts` and `scripts/baseline.mts` once into its ratchet directory (default `scripts/ratchets/`): the gate and CI call these copies, and every ratchet script loads `baseline.mts` from beside itself.

## Add a ratchet

Order: a native baseline of the linter or architecture tool first, an own ratchet script second (`references/native-baselines.md`: ESLint, dependency-cruiser, ArchUnitNET, stale-entry snippet).

1. Write a command that prints the current violations: entry kind, one key per line; count kind, `key<TAB>count` per line. Pick keys without line numbers so unrelated edits do not make them stale.
2. Create the baseline once: `<command> | node scripts/ratchets/baseline.mts --baseline <file> --kind entry --init`.
3. Run the check in CI: `<command> | node scripts/ratchets/baseline.mts --baseline <file> --kind entry`.

## Baseline growth

Fix a new violation; never add a baseline entry or raise a count to get green. In a review, a diff that adds a line to a baseline file or raises a number in it is a blocking finding. Only the owner merges an intended growth, by hand.

## Runner

`node scripts/ratchets/run-ratchets.mts [--dir <dir>] [--only <name>] [--init | --prune | --fix]` runs every `check-*-ratchet.mts` of the ratchet directory. Start a script from `templates/check-example-ratchet.mts`. CI: copy `templates/ratchet.yml` to `.github/workflows/ratchet.yml`.

## Ratchets

`templates/` holds five; the header of each says what it counts: `check-file-size-ratchet.mts`, `check-lint-suppressions-ratchet.mts`, `check-ts-any-ratchet.mts`, `check-skipped-tests-ratchet.mts`, `check-job-timeout-ratchet.mts`.
