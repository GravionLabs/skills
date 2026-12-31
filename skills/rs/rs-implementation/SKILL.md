---
name: rs-implementation
description: 'Rust implementation rules (clippy, rustfmt) extending `implementation`. Use when writing or changing Rust code.'
metadata:
  requires: implementation
---

## Framework

- **Lint**: Clippy and rustfmt stay clean. A new repository, a suppression, or a migration from `allow` to `expect`: read `references/lints.md`
- **Dependency policy**: `templates/deny.toml` for cargo-deny; an ignore or a new license: read `references/deny.md`
- **Design**: before adding a crate, module, type, trait or Tauri command, read `references/design.md`; the rules of every language stay in `implementation` `references/design.md`
- **Build time, errors, unsafe, async**: read `references/conventions.md`
- **Tauri** (desktop and mobile: Android, iOS): only when `detect-techstack` reports `frameworks: ["tauri"]`, read `references/tauri.md`

## Review rules

- 🔴 `cargo deny check` fails (when `deny.toml` exists)
- 🔴 `unsafe` block without a `// SAFETY:` comment or with avoidable scope
- 🔴 Blocking calls inside `async` code
- 🟡 `anyhow` in a library's public API, or stringly-typed errors instead of `thiserror`
- 🟡 A rule inside a `#[tauri::command]` instead of in a crate without Tauri; 🔴 where the project states that border
- 🟡 A dependency on `tauri` in a core crate (one meant to work without Tauri); 🔴 where the project states that border
- 🟢 Missing `Debug` derive or doc comment on public items
