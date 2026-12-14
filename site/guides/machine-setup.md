# Set up a machine for the loop

What the machine that runs [`deliver-loop`](deliver.md) needs besides the skills: a GitHub App for the sessions, a shared Rust build cache and limits that fit its cores.

## GitHub App for the sessions

Without an app every worker session uses the owner's login and shares its 5 000 requests per hour; parallel loops exhaust it. With an app each installation has its own rate limit (at least 5 000 per hour, more in an organization), apart from the owner's. The token has only the permissions below (least privilege). The loop's own reads of the repository's issues, pull requests and milestones (planning, the waits) also use the app; writes, the merge and reads the app has no permission for (checks, Actions, rulesets) keep the owner's login, and a read the token cannot answer is asked again with the login.

1. Open _Settings → Developer settings → **GitHub Apps**_ and create a new app. Not _OAuth Apps_: a client ID `Iv23…` is a GitHub App, `Ov23…` an OAuth App. An OAuth App has a client secret and no private key; delete one created by mistake.
2. Switch the webhook off.
3. Repository permissions: _Contents_, _Pull requests_, _Issues_ and _Workflows_, each read and write. Nothing else. _Workflows_ lets a session push a change under `.github/workflows/`. An installation that does not grant it yet (a permission added later must be accepted on the installation) still works: the loop mints the token without it, logs that, and hands a workflow change over to you.
4. _Where can this GitHub App be installed?_ **Only on this account.**
5. On the app's _General_ page, generate a private key. Store it outside any checkout with mode `0600`, for example `~/.config/gravionlabs/deliver-app.pem`.
6. _Install App_ on the organization: all repositories or the ones the loop works on. An app that is created but not installed makes the mint answer 404 on `/repos/<owner>/<repo>/installation`.
7. Name the app ID and the key file in the [machine config](#limits-per-machine) `~/.config/gravionlabs/deliver.json`:

```json
{
  "app": { "appId": "<app id>", "keyFile": "~/.config/gravionlabs/deliver-app.pem" }
}
```

A key from a password manager: `"keyCommand": "op read op://…"` instead of `keyFile`. The machine config is read however the loop is started. Exports in the shell profile (`DELIVER_APP_ID`, `DELIVER_APP_KEY_FILE`) still work and win over the file, but a loop started without a shell (an agent host such as poimen `start_shell`, a service) never sees them and silently uses your login.

Check it:

```powershell
node <skill-dir>/scripts/gates/app-token.mts <owner>/<repo> --out <file>   # answers pass
deliver-loop … --dry-run                                                     # prints "session token: GitHub App (machine config)"
```

A token lives 60 minutes, so run the loop with `--session-minutes 55` (the default is 90). A running loop keeps its settings: restart it after you change them. See also [The session token](deliver.md#the-session-token).

## Shared Rust build cache

sccache shares compiled crates between the worktrees of all loops.

1. Install it: `cargo install sccache --locked` or the system package manager.
2. Set it in `~/.cargo/config.toml`:

   ```toml
   [build]
   rustc-wrapper = "sccache"
   ```

   Never in a repository's `.cargo/config.toml`, and not as `RUSTC_WRAPPER` in `workerEnv` of a repository: cargo fails where sccache is missing, CI included (it caches with rust-cache).

3. Raise `SCCACHE_CACHE_SIZE` above the 10 GB default (for example `40G`) in the environment of the server. It applies after `sccache --stop-server`.
4. Set `CARGO_INCREMENTAL=0` for the loop workers only (`workerEnv` of the machine config below), because sccache does not cache incremental builds.
5. Check the hits with `sccache --show-stats`.
6. Keep one server running that no session started (below).

### Who starts the server

A cargo call through sccache starts a server when none runs, and the server inherits the environment of that call. Every worker session of the loop has a `TMPDIR` of its own, which the loop removes when the session ends. A server started from inside a session keeps writing its temporary files there, outlives the session and then fails every compile of every loop and of your own builds; agents work around it with `RUSTC_WRAPPER=` and build without the cache.

The loop therefore starts the server itself before it starts a session (with its own environment and `SCCACHE_IDLE_TIMEOUT=0`, so it does not exit between sessions) and logs `sccache server started by the loop`. `DELIVER_BUILD_CACHE=off` turns that off. A server that is already running is left alone, also a broken one: stop it with `sccache --stop-server`.

Better still, run the server as a user service, so it is there before any loop or session builds. Linux (systemd), `~/.config/systemd/user/sccache.service`:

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

`sccache` without arguments and with `SCCACHE_START_SERVER=1 SCCACHE_NO_DAEMON=1` is the server in the foreground; `sccache --start-server` forks and exits, and systemd then stops the unit with its server.

On macOS a launchd agent with the same environment does the same.

Do not share a `CARGO_TARGET_DIR` between worktrees: concurrent builds block each other on its lock.

## Limits per machine

`machineSessions`, `maxLoad` and the Rust limits of the workers (`CARGO_BUILD_JOBS`, `RUST_TEST_THREADS`) depend on the cores of the machine, so they belong in the [machine config](https://github.com/GravionLabs/skills/blob/main/skills/delivery/deliver/references/machine-config.md) `~/.config/gravionlabs/deliver.json`, not in a repository. Example for a 16-thread machine running two sessions at a time, each with 8 build jobs and 4 test threads:

```json
{
  "machineSessions": 2,
  "maxLoad": 16,
  "workerEnv": {
    "CARGO_BUILD_JOBS": "8",
    "RUST_TEST_THREADS": "4",
    "CARGO_INCREMENTAL": "0"
  }
}
```

The log names the source of each setting at the start (`machineSessions 2 (machine config)`).
