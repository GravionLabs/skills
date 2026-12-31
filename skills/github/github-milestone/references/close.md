# close

Release routine: tag, `create` the next milestone if missing, then `close M<nnn> [--version <x.y.z>] [--move-to M<nnn>]`; `--move-to` needs a target that already exists and is open.

- `closed: true`: report `closed milestone <title>` and, for `moved[]`, `moved #a, #b to <M<nnn>>`.
- `closed: false` with `state: closed`: report `milestone <title> was already closed`.
- `closed: false` with `openIssues[]`: nothing was closed or renamed. List them and ask whether to rerun with `--move-to M<nnn>` (`create` the target first).
- Exit 1 after a failed move or close: report the message, then rerun the same command; it continues with the issues that are still open there.
- `--force` moves a PBI or Bug with a parent issue anyway: pass it only when the user asks. `--dry-run` reports the same result and writes nothing.
