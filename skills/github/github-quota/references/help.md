# /github-quota

## Usage

```
/github-quota setup [--dir <dir>]
/github-quota remove [--dir <dir>]
/github-quota status [--dir <dir>]
/github-quota report [--day <YYYY-MM-DD>]
/github-quota help
```

Installs the `gh` wrapper of pinax, which logs one line per `gh` call on this machine and revalidates plain `gh api` reads with an ETag cache (a 304 costs no quota), and reports from that log who uses the GitHub quota. macOS, Linux and Windows. Needs `pinax` on `PATH`: a release archive of https://github.com/GravionLabs/pinax/releases/latest, or `cargo install --git https://github.com/GravionLabs/pinax --locked pinax-cli`.

## Arguments and flags

- `setup` (`pinax setup-wrapper`): places the wrapper in `<dir>`, replaces the former `github-quota` wrapper, removes its old cache entries. Changes no shell profile or `Path` setting.
- `remove` (`pinax remove-wrapper`): deletes the wrapper; the log stays.
- `status` (`pinax wrapper-status`): whether the wrapper is first on `PATH`, the real `gh` behind it and where the log is.
- `report` (`pinax report`): the calls of one UTC day, per hour.
- `--dir <dir>`: directory of the wrapper; default `~/.local/bin` (macOS, Linux), `%LOCALAPPDATA%\pinax\bin` (Windows).
- `--day <YYYY-MM-DD>`: the day of the report, default today (UTC).

## Set up and remove per system

- macOS and Linux: `setup` writes `<dir>/gh`; `remove` deletes it.
- Windows: `setup` copies pinax to `<dir>\gh.exe`, so run it again after each pinax update; `remove` deletes the copy. When `<dir>` is not before the real `gh`, put it first in the system `Path`.

## Examples

```
/github-quota setup
/github-quota status
/github-quota report
/github-quota report --day 2026-12-19
/github-quota remove
```

## Log and cache

See https://gravionlabs.github.io/pinax/gh-wrapper (`GITHUB_QUOTA_CACHE=off` turns the cache off) and https://gravionlabs.github.io/pinax/report.

## See also

- Guide: `site/guides/github-quota.md`
