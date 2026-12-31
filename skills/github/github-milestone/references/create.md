# create, insert

`create [M<nnn> [<Topic>]]` → without a name the next free number. `created: true` reports `created milestone <title>`; `created: false` reports `milestone <title> exists (<state>)`.

`releaseTest` set (only with `release.test` in `.agents/config.json`, `site/usage/project-config.md`; `--no-release-test` skips it) → add `release-test issue #<n> created|exists`. That issue (label `release-test`) is the RC test of the milestone, one per milestone and its last item; the loop never takes it as work. `insert` does the same after creating `M<nnn>`.

`insert M<nnn> [--dry-run]` puts a new milestone before `M<nnn>` and renames the open ones from there on. Run `--dry-run` first: it prints `renames[]` and writes nothing. Everyday alternative without renaming: `create M1.1`. Report the renames and every entry of `references[]` (old names that are not rewritten): the user decides.
