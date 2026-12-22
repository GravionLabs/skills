# Set up a machine for the loop

What the machine that runs [`deliver-loop`](deliver.md) needs besides the skills: a limit of sessions that fits it and, for Rust, a shared build cache. Sessions and the loop use your `gh` login.

## Limits per machine

`sessions` is the number of agent sessions that all loops of the machine run at once (default 4). It depends on the machine, so it belongs in the [machine config](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/references/machine-config.md) `~/.config/gravionlabs/deliver.json`, not in a repository:

```json
{ "sessions": 2 }
```

## Trusted repositories

With [pinax](https://github.com/GravionLabs/pinax) the loop reads repositories of the same owner as the run's repository from their local copy. To read repositories of other owners the same way, list them in the machine config, as `owner/name` or `owner/*` (case-insensitive):

```json
{ "trustedRepos": ["acme/platform", "partner-org/*"] }
```

The first read of a repository without a local copy syncs all its issues and comments once; the log says `pinax: first sync of <repo>`. Every other repository is read with `gh`. A wrong value ends the loop with exit 64 and names the file.

## GitHub quota

All loops, sessions and terminals of all machines share the quota of your `gh` login. To see which of them uses it, install the `gh` wrapper of pinax on each machine with `github-quota`: [Measure the GitHub quota](github-quota.md).

## poimen settings

[poimen](https://gravionlabs.github.io/poimen/guide/runs) 0.84.0 and newer has no runner built in and does not know the labels of these skills. `/poimen-setup` adds both to `~/.config/poimen/config.json`: the runner `deliver-loop`, the levels `objective` and `pbi`, and `interactive` and `release-test` as labels that need you. It shows the changes first, keeps your own entries and comments, and writes only after your confirmation.

`deliver-loop` takes a milestone by its short name (`M016`). poimen passes the whole title, so a milestone titled `M016 (0.34.0)` is refused; start its issues instead, or the loop in a shell.

## Shared Rust build cache

sccache shares compiled crates between the worktrees of all loops.

1. Install it: `cargo install sccache --locked` or the system package manager.
2. Set it in `~/.cargo/config.toml`:

   ```toml
   [build]
   rustc-wrapper = "sccache"
   ```

   Never in a repository's `.cargo/config.toml`: cargo fails where sccache is missing, CI included (it caches with rust-cache).

3. Raise `SCCACHE_CACHE_SIZE` above the 10 GB default (for example `40G`) in the environment of the server. It applies after `sccache --stop-server`.
4. Check the hits with `sccache --show-stats`.

A cargo call through sccache starts a server when none runs, and the server inherits the environment of that call. Every session of the loop has a `TMPDIR` of its own, which the loop removes when the session ends, so a server started from inside a session breaks later. Run the server as a user service, so it is there before any session builds. Linux (systemd), `~/.config/systemd/user/sccache.service`:

```ini
[Unit]
Description=sccache server shared by all builds

[Service]
Environment=SCCACHE_START_SERVER=1 SCCACHE_NO_DAEMON=1 SCCACHE_IDLE_TIMEOUT=0 SCCACHE_CACHE_SIZE=40G
Environment=TMPDIR=%h/.cache/sccache-tmp
ExecStartPre=/usr/bin/mkdir -p %h/.cache/sccache-tmp
ExecStart=%h/.cargo/bin/sccache
Restart=on-failure

[Install]
WantedBy=default.target
```

```sh
sccache --stop-server; systemctl --user daemon-reload; systemctl --user enable --now sccache
```

On macOS a launchd agent with the same environment does the same. Do not share a `CARGO_TARGET_DIR` between worktrees: concurrent builds block each other on its lock.
