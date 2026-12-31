# Clippy lint set

`templates/workspace-lints.toml` is the lint set for a new repository: copy it into the root `Cargo.toml`; each member crate opts in with `[lints]` and `workspace = true`. An existing repository has the set of its own `Cargo.toml`, often a smaller one; that set applies, and a migration is its own change.

`templates/clippy.toml` goes next to the `Cargo.toml` of the workspace (in a Tauri app `src-tauri/clippy.toml`).

## Suppressing a lint

`#[expect(lint, reason = "…")]` on the smallest item, never `#[allow]`. Clippy reports an `expect` that is no longer met (`unfulfilled_lint_expectations`): remove it.

## Migrating an existing repository

1. Add the set and `templates/clippy.toml`
2. `pwsh scripts/Convert-AllowToExpect.ps1 -Path <repo> [-WhatIf]` turns every `allow` into an `expect` with a reason and lists the expectations that are not met: remove those, or put `allow` back with a comment when the lint fires only under another `cfg`
3. Replace each reason "legacy suppression" with the real one
