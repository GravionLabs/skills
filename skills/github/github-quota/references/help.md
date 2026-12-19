# /github-quota

## Usage

```
/github-quota setup [--dir <dir>]
/github-quota remove [--dir <dir>]
/github-quota status [--dir <dir>]
/github-quota report [--day <YYYY-MM-DD>]
/github-quota help
```

Installs a `gh` wrapper that logs one line per `gh` call on this machine, revalidates plain `gh api` reads with an ETag cache (a 304 costs no quota) and reports from that log who uses the GitHub quota. macOS and Linux.

## Arguments and flags

- `setup`: installs the wrapper as `<dir>/gh`, checks `gh --version` through it, prints how to remove it. Refuses to overwrite a file that is not the wrapper. Changes no shell profile: when `<dir>` is not on `PATH` before the real `gh`, it prints the line to add.
- `remove`: deletes the wrapper; the log stays.
- `status`: whether the wrapper is first on `PATH`, the real `gh` behind it and where the log is.
- `report`: per UTC hour the calls (REST, GraphQL, other; cache hit, miss, pass), per working directory and agent, per call, and the polls.
- `--dir <dir>`: directory of the wrapper, default `~/.local/bin`.
- `--day <YYYY-MM-DD>`: the day of the report, default today (UTC).
- `setup` and `report` remove log files older than 14 days.

## Examples

```
/github-quota setup
/github-quota status
/github-quota report
/github-quota report --day 2026-12-19
/github-quota remove
```

## Config

`GITHUB_QUOTA_CACHE=off` turns the ETag cache off. The log is in `${XDG_STATE_HOME:-~/.local/state}/gh-calls/`, the cache in `${XDG_STATE_HOME:-~/.local/state}/gh-cache/`.

## See also

- Guide: `site/guides/github-quota.md`
