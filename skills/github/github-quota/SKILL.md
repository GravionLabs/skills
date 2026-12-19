---
name: github-quota
description: 'Install a gh wrapper that logs every gh call on this machine and report who uses the GitHub API quota. Use for "/github-quota setup", "who uses the GitHub quota", "rate limit exhausted".'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Measures and saves the GitHub quota of a machine: a wrapper named `gh`, first on `PATH`, writes one log line per call, revalidates plain `gh api` reads with an ETag cache (a 304 costs no quota) and runs every other call unchanged; `report` reads the log. macOS and Linux (Windows: later). Prerequisites: `gh`, Node.js 22.18+; `jq` for caching `--jq` calls. Paths are relative to this skill's directory.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Usage: `/github-quota setup|remove|status [--dir <dir>]`, `/github-quota report [--day <YYYY-MM-DD>]`.

## Modes

```powershell
node scripts/setup.mts setup [--dir <dir>]    # setup, remove or status; <dir> default ~/.local/bin
node scripts/report.mts [--day <YYYY-MM-DD>]  # default today (UTC)
```

1. `setup`: copies `bin/gh` to `<dir>/gh` (with the path of `scripts/etag-cache.mts` written in), checks `gh --version` through it, removes log files older than 14 days and prints how to remove it. It replaces an older copy and the hand-made wrapper this one succeeds, and refuses any other file. When `<dir>` is not on `PATH` before the real `gh`, it prints the `export PATH=…` line to add; never edit a shell profile yourself, show the line to the user.
2. `remove`: deletes the wrapper (only the wrapper); the log stays.
3. `status`: whether the wrapper is installed and first on `PATH`, the real `gh` behind it, the log directory.
4. `report`: per UTC hour the calls split into REST, GraphQL and other and by cache result (`hit`, `miss`, `pass`), per working directory and agent, per call, and the polls (the same call from the same directory, with the shortest gap between two). Removes log files older than 14 days. Show its output as is.

## The log

`${XDG_STATE_HOME:-~/.local/state}/gh-calls/<UTC day>.tsv`, one tab-separated line per call: time, parent and grandparent command name, working directory, `DELIVER_RUN`, agent (`claude`, `opencode`), kind of token (`app` for `ghs_`, `login-env` for another `GH_TOKEN`/`GITHUB_TOKEN`, `login`), method (`api` only), call, cache (`hit` for a 304 from the cache, `miss` for a new answer stored, `pass` for a call not cached; older lines lack it). Columns, classes and retention live in `scripts/log-format.mts`.

- The call is at most two command words (`pr checks`, `secret set`), or `api <route>` without its query string. Never a token, a header, a flag value (`-f`, `-F`, `--body`) or stdin.
- A log that cannot be written is skipped silently; the call runs anyway.
- Nothing is scheduled: old files go only when `setup` or `report` runs.

## Call classes

| Class   | Calls                                                                                     |
| ------- | ----------------------------------------------------------------------------------------- |
| GraphQL | `api graphql`, `pr view`, `pr list`, `pr checks`, `issue view`, `issue list`, `repo view` |
| REST    | `api <route>`, `run *`, `release *`, `label *`                                            |
| other   | every other call (local, or not classified)                                               |

## The ETag cache

`scripts/etag-cache.mts` answers a plain REST read: `gh api <route>` with method GET (none or `-X GET`), only `-H`, `--jq`/`-q` and `--silent` as flags, no own `If-*` header, no `{owner}` placeholder, stdout not a terminal.

- It sends `If-None-Match` with the stored ETag for the same host, token (hashed, never stored), route and headers; on 304 it prints the stored body, on 200 it stores body and ETag. Every read asks GitHub: no caller sees an older state than without the wrapper.
- `--jq` is applied with the `jq` binary to the stored body and printed as `gh` prints it; without `jq` on `PATH` such a call is not cached.
- Anything else (fields, `--input`, `--paginate`, `--template`, `-i`, GraphQL, other methods), an HTTP error and a broken cache entry: the real `gh` runs the call unchanged.
- Entries: `${XDG_STATE_HOME:-~/.local/state}/gh-cache/`, mode 0600; unused for 7 days or beyond 64 MiB in total they go on the next store. `GITHUB_QUOTA_CACHE=off` turns the cache off.

## Gotchas

- The wrapper finds the real `gh` as the next `gh` on `PATH` after its own directory; it skips its own directory however often `PATH` names it, other copies of itself, and (by `GH_QUOTA_PID`) a wrapper behind it that runs it again. A `gh` the real `gh` starts in a child shell (a `gh` shell alias) runs the first `gh` again and is logged.
- Its output is that of the real `gh`: arguments, stdin, stdout, stderr and exit code for every call it does not cache; for a cached read the same stdout and exit code as `gh` for the same answer.
- Guide: `site/guides/github-quota.md` of GravionLabs/skills.
