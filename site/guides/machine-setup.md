# Set up a machine for the loop

What the machine that runs [`deliver-loop`](deliver.md) needs besides the skills: a limit of sessions that fits it and, for Rust, a shared build cache. Sessions and the loop use your `gh` login.

## Reads of agent sessions through the GitHub App (opt-in)

Agent sessions you start yourself (Claude Code, Copilot CLI) poll with `gh` and spend your rate limit. With a [GitHub App set up](deliver.md), a `gh` wrapper sends their reads through an installation token of the app instead. It needs `node` on `PATH` and a POSIX shell (Linux, macOS). Nothing changes until you link it as `gh` into a directory that comes before the real `gh` on `PATH`; the path below is that of a global install of the skills:

```sh
chmod +x ~/.agents/skills/deliver/bin/gh
ln -s ~/.agents/skills/deliver/bin/gh ~/.local/bin/gh
command -v gh   # ~/.local/bin/gh
```

Remove the link to turn it off, or set `DELIVER_GH_WRAPPER=off` for one shell or call.

**Through the app:** `gh api` reads of a `repos/<owner>/<name>/` route, a GraphQL `query` of one `repository(owner:"…",name:"…")`, `pr view|list|checks|diff`, `issue view|list`, `repo view`, `run view|list|watch`, `release view|list` and `label list`. The repository is that of `--repo`/`-R`, the route or query, else `GH_REPO`, `gh repo set-default` or the `origin` remote. The token has read permissions only and is limited to that repository. A read that fails with it (401, 403, 404, a permission or rate limit error) is repeated once with your login.

**With your login, unchanged:** every write (merge, labels, `gh api` with a method or field flag, a `mutation`), `auth`, `api user` and other calls without a repository, `search`, a GraphQL query with `search` or `viewer`, other hosts, a call with `GH_TOKEN`, `GITHUB_TOKEN` or `GH_ENTERPRISE_TOKEN` set, and every call whose output is a terminal (so colors, pager and prompts work). The loop's worker and review sessions have the wrapper off.

**Limits:**

- The agent's shell can still read the key file, as it can for the loop. A `keyCommand` that asks you to confirm is the stricter option; it asks whenever a token is minted, about once an hour per repository.
- The output of a read with the app appears when the call ends, also for `run watch` and `pr checks --watch`.
- A call with a flag before the command (`gh -R o/r pr view`) uses your login.

## Limits per machine

`sessions` is the number of agent sessions that all loops of the machine run at once (default 4). It depends on the machine, so it belongs in the [machine config](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/references/machine-config.md) `~/.config/gravionlabs/deliver.json`, not in a repository:

```json
{ "sessions": 2 }
```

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
