# Tauri conventions

Load only when `detect-techstack` reports `frameworks: ["tauri"]`. For Tauri 2, desktop and mobile.

## Layout and separation

- The frontend follows `ts-implementation` or `ng-implementation`
- What a `#[tauri::command]` holds, and where state and rules belong: `design.md`
- The frontend reaches the filesystem, shell and network only through your commands or granted plugin APIs; everything crosses the IPC boundary as a command or event
- Treat every command argument as untrusted input: validate paths (no traversal outside an allowed root), never build shell commands from strings, and keep a strict CSP in `tauri.conf.json`
- Run cargo commands in `src-tauri/`; `pnpm tauri dev` and `pnpm tauri build` run from the project root

## Commands

- Errors: a `thiserror` enum that implements `Serialize` with a message the user may see; log internals instead of returning them. Never `anyhow::Error` or a `String` ad hoc
- Async commands for I/O; never block the main thread

## Capabilities and permissions (Tauri 2)

- Every command and plugin API the frontend may call is granted in `src-tauri/capabilities/*.json` via `permissions`, scoped per window
- Commands registered in `generate_handler!` are callable from every window unless restricted; define an app manifest (`tauri_build::Attributes` with `AppManifest::commands`) and grant them per window in a capability
- Never add a wildcard scope to silence a permission error; add the specific permission

## Mobile (Android, iOS)

- `src-tauri/gen/android` and `src-tauri/gen/apple` are generated but committed: edit them only where Tauri expects it (Gradle and Xcode settings, signing); never regenerate them over local changes without a diff
- Desktop-only plugins are registered under `#[cfg(desktop)]`; capabilities are scoped with `"platforms": ["android", "iOS"]`
- The Kotlin and Swift code of a plugin follows `kt-implementation` and `swift-implementation`; it requests an OS permission only for the command that needs it, when it needs it
