# Rust conventions

## Build time and size

- Workspace root `Cargo.toml` of a new project: `[profile.dev] debug = "line-tables-only"` and `[profile.dev.package."*"] debug = false`
- A new dependency gets only the features in use (`default-features = false` where the defaults pull more)

## Errors

- Library: one `thiserror` enum per module or crate, never `Box<dyn Error>`

## unsafe

- A minimal block in a safe function, with `// SAFETY:`

## async (tokio)

- Spawned tasks need an owner: keep the `JoinHandle` or use a `JoinSet`
