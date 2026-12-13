# create, insert

`create [M<nnn> [<Topic>]]` → without a name the next free number. `created: true` reports `created milestone <title>`; `created: false` reports `milestone <title> exists (<state>)` and changes nothing. `releaseTest` set (only with `release.test` in `.agents/config.json`, `site/usage/project-config.md`; `-NoReleaseTest` skips it) → add `release-test issue #<n> created|exists`; `New-ReleaseTestIssue.ps1` makes `[PBI] test: release candidate test of M<nnn> on <platforms>` (labels `pbi`, `release-test`, `interactive`, body from `release.test.template` plus `Tier: interactive`), never a second one per milestone. `insert` does the same after creating `M<nnn>`.

`insert M<nnn> [--dry-run]` puts a new milestone before `M<nnn>`: every open `M<kkk>` with kkk ≥ nnn (and its sub-numbered ones, topic and version kept) is renamed to `M<kkk+1>`, from the highest down so no title collides, then `M<nnn>` is created. Run `--dry-run` (`-DryRun`) first: it prints `renames[]` and writes nothing. Closed milestones are never touched; a closed or unmoved milestone at a target number is exit 1 before the first write. Everyday alternative without renaming: `create M1.1`. Report the renames and every entry of `references[]` (old names in issue bodies of the shifted milestones, `ROADMAP.md`, `release-review-M<n>.json` state files): nothing is rewritten, the user decides.

## Gotchas

- `create` never renames, edits or closes a milestone, and drops a leading `v` from the name.
