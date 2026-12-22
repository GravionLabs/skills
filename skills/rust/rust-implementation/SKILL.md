---
name: rust-implementation
description: 'Rust implementation rules (clippy, rustfmt) extending `implementation`. Use when writing or changing Rust code.'
metadata:
  requires: implementation
---

## Framework

- **Build**: `cargo build` (check fast with `cargo check`)
- **Lint**: `cargo clippy --all-targets --all-features -- -D warnings` is mandatory; fix warnings, never silence them blindly
- **Lint set**: `[workspace.lints]` from `templates/workspace-lints.toml`, suppressions as `#[expect(…, reason)]`, `templates/clippy.toml`: read `references/lints.md`; migrate `allow` to `expect` with `pwsh scripts/Convert-AllowToExpect.ps1 -Path <dir> [-WhatIf]`
- **Dependency policy**: `templates/deny.toml` for cargo-deny (advisories, licenses, bans, sources; ignores need reason and expiry): read `references/deny.md`
- **Modules, errors, unsafe, async**: read `references/conventions.md` (relative to this skill's directory)
- **Tauri** (desktop and mobile: Android, iOS): only when `detect-techstack` reports `frameworks: ["tauri"]`, read `references/tauri.md`

## Conventions

- Naming: `snake_case` functions/variables/modules, `PascalCase` types and traits, `SCREAMING_SNAKE_CASE` constants
- Errors: `thiserror` enums in libraries, `anyhow` at binary/app boundaries; propagate with `?`
- Prefer borrowing (`&str`, `&[T]`) in parameters; derive `Debug` on public types
- `unsafe` only with a `// SAFETY:` comment and a minimal scope
- File naming: `snake_case.rs`; one module per file

## Review rules

- 🔴 `cargo deny check` fails (when `deny.toml` exists)
- 🔴 `unsafe` block without a `// SAFETY:` comment or with avoidable scope
- 🔴 Blocking calls inside `async` code
- 🟡 `anyhow` in a library's public API, or stringly-typed errors instead of `thiserror`
- 🟡 clippy or rustfmt not clean
- 🟡 Needless `.clone()`, `String`/`Vec<T>` parameters where `&str`/`&[T]` suffice
- 🟢 Missing `Debug` derive or doc comment on public items
- Tests follow `rust-test`
