# Measure the GitHub quota

A GitHub login has 5,000 REST calls (the core quota) and 5,000 GraphQL points an hour, shared by every program on every machine that uses it: the loop, agent sessions, your own terminal. When the quota runs out, every caller fails until the hour resets. The `github-quota` skill shows who uses it: a wrapper named `gh` logs every call of the machine, and a report sums the log up per hour.

## Set it up on each machine

The wrapper only sees the calls of the machine it is installed on, so install it on every machine that uses the login (macOS and Linux; Windows follows later).

```powershell
node <skill-dir>/scripts/setup.mts setup
```

or `/github-quota setup` in an agent session. It:

- copies the wrapper to `~/.local/bin/gh` (`--dir <dir>` for another directory),
- runs `gh --version` through it,
- prints how to remove it.

The wrapper must come before the real `gh` on `PATH`. When `~/.local/bin` is not there yet, `setup` prints the line to add to your shell profile (`~/.zshrc`, `~/.bashrc`) and changes no profile itself:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Open a new shell, then check it: `/github-quota status` says whether the wrapper is first on `PATH`, which real `gh` it runs and where the log is. The loop and agent sessions started from that shell pick it up; restart the ones that run.

`setup` refuses to overwrite a `gh` that is not the wrapper. It replaces an older copy and the hand-made wrapper this skill succeeds.

## What the wrapper does

It runs the next `gh` on `PATH` after its own directory with the same arguments, stdin, stdout, stderr and exit code. It never changes a call. It skips its own directory, however often `PATH` names it, and other copies of itself, so it never calls itself. When the log cannot be written (a full disk, a read-only directory), the call runs anyway, without a message.

## What is logged

One line per call in `~/.local/state/gh-calls/<day>.tsv` (`$XDG_STATE_HOME/gh-calls` when that is set), one file per UTC day, tab-separated:

| Column      | Example                            |
| ----------- | ---------------------------------- |
| time (UTC)  | `2026-12-19T07:35:12Z`             |
| parent      | `node`                             |
| grandparent | `zsh`                              |
| directory   | `/Users/me/src/repo`               |
| run         | `DELIVER_RUN`, else `-`            |
| agent       | `claude`, `opencode` or `-`        |
| token       | `app`, `login-env` or `login`      |
| method      | `GET`, `POST` (`gh api` only)      |
| call        | `pr checks`, `api repos/o/r/pulls` |

The token column is the kind of token only: `app` for a GitHub App token (`ghs_…`) in `GH_TOKEN` or `GITHUB_TOKEN`, `login-env` for another token there, `login` for the stored `gh auth` login.

## What is never logged

- No token, no header (`-H`), no field value (`-f`, `-F`, `--input`), no `--body` and no stdin.
- No argument beyond the first two command words (`issue comment`, not the issue number or its text), and for `gh api` only the route, without its query string.
- `gh secret …` and `gh auth …` log their two command words only (`secret set`, `auth token`).
- The parent and grandparent are command names, never their arguments.

## The report

```powershell
node <skill-dir>/scripts/report.mts [--day 2026-12-19]
```

or `/github-quota report [--day <date>]`. For each UTC hour of the day (default today):

- the calls, split into REST (core quota), GraphQL and other,
- the calls per working directory and agent,
- the calls by call, each with its class,
- the polls: the same call from the same directory more than once, with the shortest gap between two of them. A poll with a short gap and many calls is the first thing to slow down.

The class comes from the call: `api graphql`, `pr view|list|checks`, `issue view|list` and `repo view` are GraphQL; `api <route>`, `run …`, `release …` and `label …` are REST; the rest is other. The table is in the skill.

The report covers one machine. Compare the reports of all machines with `gh api rate_limit` for the login's total.

## Old logs

`setup` and `report` remove log files older than 14 days. Nothing is scheduled: no cron job, service or timer. Without a run of either, the files stay.

## Remove it

```powershell
node <skill-dir>/scripts/setup.mts remove
```

or `/github-quota remove`, or delete `~/.local/bin/gh`. Either undoes it: `gh` is the real one again. The log stays in `~/.local/state/gh-calls/`; delete it by hand when you no longer need it. Remove the `PATH` line from your profile when nothing else lives in `~/.local/bin`.
