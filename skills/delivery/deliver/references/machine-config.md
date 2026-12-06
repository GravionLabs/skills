# Machine config

`$XDG_CONFIG_HOME/gravionlabs/deliver.json` (`~/.config/…` without it, `%APPDATA%\…` on Windows): `machineSessions`, `maxLoad`, `workerEnv` as under `deliver`. No file: no error; invalid JSON or an unknown key: exit 64 naming file and key.

- `machineSessions`, `maxLoad`: flag, machine config, repository config, default.
- `workerEnv`: merged, the machine wins; same validation, errors name the file.
- With a machine config the log names each source at the start (`machineSessions 2 (machine config)`).
- Rust, per machine: `"workerEnv": { "CARGO_BUILD_JOBS": "4", "RUST_TEST_THREADS": "4", "CARGO_INCREMENTAL": "0" }`. `RUSTC_WRAPPER=sccache` belongs in `~/.cargo/config.toml`, not in `workerEnv`.

Read by `scripts/machine-config.mts`; the order of a setting is `resolveSetting`, the `workerEnv` merge is in `worker-env.mts`.
