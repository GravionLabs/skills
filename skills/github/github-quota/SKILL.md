---
name: github-quota
description: 'Install the pinax gh wrapper, which logs every gh call on this machine, and report who uses the GitHub API quota. Use for "/github-quota setup", "who uses the GitHub quota", "rate limit exhausted".'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Measures and saves the GitHub quota of a machine with the `gh` wrapper of [pinax](https://gravionlabs.github.io/pinax/gh-wrapper): a `gh`, first on `PATH`, writes one log line per call and revalidates plain `gh api` reads with an ETag cache (a 304 costs no quota). macOS, Linux and Windows. Prerequisites: `pinax`, `gh`; `jq` for caching `--jq` calls.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Usage: `/github-quota setup|remove|status [--dir <dir>]`, `/github-quota report [--day <YYYY-MM-DD>]`.

## Run a mode

Run this block in PowerShell 7 for every mode. Change only its first two lines: `$mode`, and `$options` with the caller's `--dir` or `--day` and its value, one string each (`@('--dir', '/opt/bin')`).

```powershell
$mode = 'status'
$options = @()
if (-not (Get-Command pinax -CommandType Application -ErrorAction Ignore)) {
    'pinax is not on PATH. Install it, then run this again:'
    '  a release archive of https://github.com/GravionLabs/pinax/releases/latest (put pinax on PATH), or'
    '  cargo install --git https://github.com/GravionLabs/pinax --locked pinax-cli'
    exit 1
}
$command = @{ setup = 'setup-wrapper'; remove = 'remove-wrapper'; status = 'wrapper-status'; report = 'report' }[$mode]
pinax $command @options
$code = $LASTEXITCODE
if ($mode -eq 'setup' -and $code -eq 0) {
    # entries of the cache of the former wrapper; pinax stores *.cache beside them
    $state = $env:XDG_STATE_HOME ? $env:XDG_STATE_HOME : (Join-Path $HOME '.local/state')
    Remove-Item (Join-Path $state 'gh-cache/*.json') -ErrorAction Ignore
}
exit $code
```

Show the output as is.

## Modes

1. `setup`: places the wrapper in `<dir>` (default `~/.local/bin`, on Windows `%LOCALAPPDATA%\pinax\bin`), replaces the former `github-quota` wrapper there and refuses any other `gh`. When `<dir>` is not on `PATH` before the real `gh`, it prints what to add: never edit a shell profile or a `Path` setting yourself, show it to the user.
2. `remove`: deletes the wrapper (only the wrapper); the log stays.
3. `status`: whether the wrapper is installed and first on `PATH`, the real `gh` behind it, the log directory.
4. `report`: one UTC day of the log (default today), per hour ([pinax report](https://gravionlabs.github.io/pinax/report)).

On Windows the wrapper is a copy of the binary: run `setup` again after each pinax update.

The log (`gh-calls/`), the cache (`gh-cache/`, off with `GITHUB_QUOTA_CACHE=off`) and which calls are cached: [pinax gh wrapper](https://gravionlabs.github.io/pinax/gh-wrapper). Guide: `site/guides/github-quota.md` of GravionLabs/skills.
