# Machine config

`$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows): `machineSessions`, `maxLoad`, `workerEnv` as under `deliver`, and `app`. No file: no error; invalid JSON or an unknown key: exit 64 naming file and key.

- `machineSessions`, `maxLoad`: flag, machine config, repository config, default.
- `workerEnv`: merged, the machine wins; same validation, errors name the file.
- `app`: the GitHub App of the sessions, `{ "appId": "<id>", "keyFile": "~/.config/gravionlabs/deliver-app.pem" }` or with `keyCommand`. Read only when no `DELIVER_APP_*` variable is set; a wrong shape exits 64 naming the file. Use it instead of the shell profile: a loop started without a shell (poimen `start_shell`, a service) does not see the profile's exports.
- `sessions`: the sessions at once of every new loop of the machine ([new loop](new-loop.md), default 4); `machineSessions` is read as its old name.
- With a machine config the log names each source at the start (`machineSessions 2 (machine config)`).
- Rust, per machine: `"workerEnv": { "CARGO_BUILD_JOBS": "4", "RUST_TEST_THREADS": "4", "CARGO_INCREMENTAL": "0" }`. `RUSTC_WRAPPER=sccache` belongs in `~/.cargo/config.toml`, not in `workerEnv`. With sccache as the wrapper the loop starts its server before a session (`scripts/build-cache.mts`, `SCCACHE_IDLE_TIMEOUT=0`), so no session starts one with its own `TMPDIR`; `DELIVER_BUILD_CACHE=off` turns it off.

Read by `scripts/machine-config.mts`; the order of a setting is `resolveSetting`, the `workerEnv` merge is in `worker-env.mts`.
