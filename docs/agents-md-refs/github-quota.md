# Skill `github-quota`

Read before changing `skills/github/github-quota/`.

- User-invoked: `/github-quota setup|remove|status [--dir <dir>]`, `/github-quota report [--day <date>]`. macOS and Linux; Windows (`gh.cmd` or `gh.exe` shim) is a PBI of its own.
- `bin/gh` is a POSIX sh wrapper, free of Node because it sits in front of every `gh` call of the machine. It runs the next `gh` on `PATH` after its own directory with unchanged arguments, stdin, stdout, stderr and exit code. It skips its own directory however often `PATH` names it, other copies of itself (marker on line 2) and the hand-made predecessor; `GH_QUOTA_PID` and `GH_QUOTA_SKIP` stop a loop with another wrapper behind it; when nothing follows the skipped files (a child of the real `gh`, e.g. a shell alias), it searches again without them and logs the call.
- It writes one line per call to `${XDG_STATE_HOME:-~/.local/state}/gh-calls/<UTC day>.tsv`: never a token, header, field value or stdin; at most two command words, or `api <route>` without its query string. A log that cannot be written is skipped silently.
- `scripts/log-format.mts` owns the columns, the REST/GraphQL classification table and the 14-day retention, for the later Windows wrapper too.
- `scripts/setup.mts setup|remove|status`: refuses a foreign `gh`, changes no shell profile (prints the `PATH` line). `scripts/report.mts`: per UTC hour the calls by class, by directory and agent, by call, and the polls.
- Old logs go only on `setup` and `report`; nothing is scheduled (no cron, service or timer).
- The ETag cache and the app token build on this wrapper as further PBIs; this skill only logs, it never changes a call.
- Guide: `site/guides/github-quota.md`. Tests: `test/skills/github/github-quota-{shim,report,setup}.test.ts`.
