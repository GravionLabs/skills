# Rust conventions

## Build time and size

- Workspaces: shared dependency versions in `[workspace.dependencies]`
- Workspace root `Cargo.toml` of a new project: `[profile.dev] debug = "line-tables-only"` and `[profile.dev.package."*"] debug = false`
- A new dependency gets only the features in use (`default-features = false` where the defaults pull more)
- Integration tests: one binary per crate, `tests/it/main.rs` with a `mod` per topic, no `tests/<topic>.rs` (`rs-test`)

## Errors

- Library: one `thiserror` enum per module or crate, never `Box<dyn Error>`
- Binary/app boundary: `anyhow::Result` with `.context("what failed")`

## unsafe

- `#![forbid(unsafe_code)]` in crates that need none; else a minimal block in a safe function, with `// SAFETY:`

## async (tokio)

- Spawned tasks need an owner: keep the `JoinHandle` or use a `JoinSet`
