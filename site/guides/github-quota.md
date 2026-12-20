# Measure the GitHub quota

A GitHub login has 5,000 REST calls (the core quota) and 5,000 GraphQL points an hour, shared by every program on every machine that uses it: the loop, agent sessions, your own terminal. When the quota runs out, every caller fails until the hour resets. The `github-quota` skill shows who uses it and saves some of it. It installs the `gh` wrapper of [pinax](https://gravionlabs.github.io/pinax/): a `gh` that logs every call of the machine and answers repeated plain reads from an ETag cache (an unchanged answer costs no quota), and it shows the report pinax makes from the log.

## Install pinax

`pinax` must be on `PATH`: unpack a [release archive](https://github.com/GravionLabs/pinax/releases/latest), or build it:

```sh
cargo install --git https://github.com/GravionLabs/pinax --locked pinax-cli
```

Without it, every mode of `/github-quota` prints these two ways and stops. See [Install](https://gravionlabs.github.io/pinax/install).

## Set it up on each machine

The wrapper only sees the calls of the machine it is installed on, so install it on every machine that uses the login:

```sh
pinax setup-wrapper [--dir <dir>]
```

or `/github-quota setup` in an agent session, which also removes the cache entries of the former wrapper of this skill (`gh-cache/*.json`). `setup` replaces that former wrapper, refuses to overwrite any other `gh` and changes no shell profile or `Path` setting. The wrapper must come before the real `gh` on `PATH`; when it does not, `setup` prints what to add.

### macOS and Linux

The wrapper is `~/.local/bin/gh`, a `sh` script that runs `pinax gh`. When `~/.local/bin` is not before the real `gh`, add this line to your shell profile (`~/.zshrc`, `~/.bashrc`):

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Run `setup` again when the `pinax` binary moves.

### Windows

The wrapper is `%LOCALAPPDATA%\pinax\bin\gh.exe`, a copy of the pinax binary: **run `setup` again after each pinax update**. Put that directory first in the system `Path` (the user `Path` comes after it); for one PowerShell session:

```powershell
$env:Path = "$env:LOCALAPPDATA\pinax\bin;" + $env:Path
```

### Check it

Open a new shell, then `/github-quota status` (`pinax wrapper-status`) says whether the wrapper is first on `PATH`, which real `gh` it runs and where the log is. The loop and agent sessions started from that shell pick it up; restart the ones that run.

## The log and the cache

One line per call in `~/.local/state/gh-calls/<day>.tsv`, one file per UTC day; no token, header or field value. The cache is in `~/.local/state/gh-cache/`; `GITHUB_QUOTA_CACHE=off` turns it off. What is logged, which calls are cached and how long the entries stay: [pinax gh wrapper](https://gravionlabs.github.io/pinax/gh-wrapper). Logs of the former wrapper have the same path and columns and stay readable.

## The report

```sh
pinax report [--day 2026-12-19]
```

or `/github-quota report [--day <date>]`: for each UTC hour the calls split into REST, GraphQL and other and by cache result, per working directory and agent, per call, and the polls. A poll with a short gap and many calls is the first thing to slow down. See [pinax report](https://gravionlabs.github.io/pinax/report).

The report covers one machine. Compare the reports of all machines with `gh api rate_limit` for the login's total.

## Remove it

```sh
pinax remove-wrapper [--dir <dir>]
```

or `/github-quota remove`, or delete the wrapper: `~/.local/bin/gh` on macOS and Linux, `%LOCALAPPDATA%\pinax\bin\gh.exe` on Windows. `gh` is the real one again. The log stays; delete it by hand when you no longer need it. Then remove the `PATH` entry when nothing else lives in that directory.
