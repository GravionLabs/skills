# Tauri conventions

Load only when `detect-techstack` reports `frameworks: ["tauri"]`. For Tauri 2, desktop and mobile.

## Layout and separation

- Backend is Rust in `src-tauri/` (`Cargo.toml`, `tauri.conf.json`, `capabilities/`); the frontend is plain JS/TS and follows `ts-implementation` or `ng-implementation`
- Keep business logic in plain modules or a library crate; `#[tauri::command]` functions are thin adapters that parse input, call the logic and map errors; where state and rules belong: `design.md`
- The frontend reaches the filesystem, shell and network only through your commands or granted plugin APIs; everything crosses the IPC boundary as a command or event
- Treat every command argument as untrusted input: validate paths (no traversal outside an allowed root), never build shell commands from strings, and keep a strict CSP in `tauri.conf.json`
- Run cargo commands in `src-tauri/`; `pnpm tauri dev` and `pnpm tauri build` run from the project root

## Commands

- Errors: a `thiserror` enum that implements `Serialize` with a message the user may see; log internals instead of returning them. Never `anyhow::Error` or a `String` ad hoc
- Async commands for I/O; never block the main thread. No `unwrap()`/`expect()`: a panic reaches the frontend as an opaque failure

## Capabilities and permissions (Tauri 2)

- Every command and plugin API the frontend may call is granted in `src-tauri/capabilities/*.json` via `permissions`, scoped per window
- Grant the narrowest permission (for example `fs:allow-read-text-file` with a path scope) instead of broad defaults
- Commands registered in `generate_handler!` are callable from every window unless restricted; define an app manifest (`tauri_build::Attributes` with `AppManifest::commands`) and grant them per window in a capability
- Never add a wildcard scope to silence a permission error; add the specific permission

## Mobile (Android, iOS)

- `src-tauri/gen/android` and `src-tauri/gen/apple` are generated but committed: edit them only where Tauri expects it (Gradle and Xcode settings, signing); never regenerate them over local changes without a diff
- Desktop-only plugins are registered under `#[cfg(desktop)]`; capabilities are scoped with `"platforms": ["android", "iOS"]`
- The Kotlin and Swift code of a plugin follows `kt-implementation` and `swift-implementation`
