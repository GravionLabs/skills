# Measure the GitHub quota

A GitHub login has 5,000 REST calls (the core quota) and 5,000 GraphQL points an hour, shared by every program on every machine that uses it: the loop, agent sessions, your own terminal. When the quota runs out, every caller fails until the hour resets. The `github-quota` skill shows who uses it and saves some of it: a wrapper named `gh` logs every call of the machine, answers repeated plain reads from an ETag cache (an unchanged answer costs no quota), and a report sums the log up per hour.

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

It runs the next `gh` on `PATH` after its own directory with the same arguments, stdin, stdout, stderr and exit code. Only a plain read goes through the ETag cache (next section); every other call runs unchanged. It skips its own directory, however often `PATH` names it, and other copies of itself, so it never calls itself. When the log cannot be written (a full disk, a read-only directory), the call runs anyway, without a message.

## Which calls are cached

A plain REST read: `gh api <route>` with method GET (no `-X`, or `-X GET`) and no other flag than `-H`, `--jq`/`-q` and `--silent`, when its output goes to a pipe or a file. These are the reads of scripts, the loop and agent sessions. Such a call goes to `scripts/etag-cache.mts`:

- The first time, it asks GitHub for the answer with its `ETag` and stores both.
- Every later time, it asks again with `If-None-Match`. On `304 Not Modified` (which costs no quota) it prints the stored answer; on a new answer it prints and stores that one.
- It never answers without asking GitHub, so no caller sees an older state than without the wrapper.
- `--jq` is applied to the stored answer with the `jq` binary, printed as `gh` prints it. Without `jq` on `PATH` (an optional prerequisite of `check-prerequisites`), calls with `--jq` are not cached.

Not cached, run by the real `gh` unchanged:

- writes and any call with fields: `-X POST` (also `-XPOST`), `-f`, `-F`, `--field`, `--raw-field`, `--input`,
- GraphQL (`gh api graphql`) and every command other than `gh api`,
- `--paginate`, `--template`/`-t`, `-i`/`--include`, `--cache`, `--hostname` and every other flag,
- a call that sends its own `If-None-Match` (the loop does its own revalidation) or other `If-…` header,
- a route with a placeholder such as `{owner}`, and any call whose output goes to a terminal (`gh` formats that differently).

An HTTP error (404, a rate limit) is not imitated: the real `gh` runs the call again and prints its own message. A broken or unreadable cache entry counts as a miss; a call never fails because of the cache.

The entries live in `~/.local/state/gh-cache/` (`$XDG_STATE_HOME/gh-cache` when that is set), one file per token, host, route and headers, readable only by you (mode 0600). A file holds the answer and its ETag, never the token: the name is a hash, the token enters it only as a hash too. An entry unused for 7 days goes, and above 64 MiB in total the least recently used go; this happens when an entry is stored, nothing is scheduled. Each machine has its own cache.

Turn it off with `GITHUB_QUOTA_CACHE=off` in the environment (for one call or a whole shell); the wrapper then only logs.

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
| cache       | `hit`, `miss` or `pass`            |

The cache column is `hit` for an answer from the cache (a 304), `miss` for a cached read that brought a new answer, and `pass` for every call the cache did not handle. Lines written before the cache have no such column.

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

- the calls, split into REST (core quota), GraphQL and other, and by cache result (`hit`, `miss`, `pass`; a hit cost no quota),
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
