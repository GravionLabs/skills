# Rust design

Loaded by `SKILL.md`. Adds to `implementation` `references/design.md`; a convention of the project wins over both.

## Crates and modules

- The crate is the hard border, the module the soft one. Cut a crate for a surface of its own, for other dependencies or for build time; not one per type.
  - Bad: crates `user`, `user-id`, `user-error`. Good: one crate `users` with modules; `users-db` when only that part needs `sqlx`.
- A module is a subject, not a kind of item. Bad: `models.rs`, `utils.rs`. Good: `invoice.rs` with its types, functions and errors.
- `pub` only for what another module uses; `pub(crate)` when that module is in the same crate.

## Types and traits

- States are enums that cannot hold an invalid combination.
  - Bad: `struct Job { done: bool, error: Option<String> }`. Good: `enum Job { Running, Done, Failed { error: String } }`.
- Identifiers are newtypes. Bad: `fn assign(user: u64, task: u64)`. Good: `fn assign(user: UserId, task: TaskId)`.
- A trait needs two implementations or a real seam (network, clock, storage). Generic parameters do not spread through the whole crate for a test.
  - Bad: `struct App<S: Store, C: Clock, M: Mailer>` only to fake them. Good: the rule takes values (`fn is_due(invoice: &Invoice, today: Date)`); a flow that needs a fake takes it in that one function (`fn remind(invoices: &impl DueInvoices, today: Date)`).
- Rules are free of I/O and `async` where they can be, so that a test needs no runtime: read, decide in a plain `fn`, write.

## Tauri commands

- A command checks its input, calls a function of a crate without Tauri and maps the error. No rule in it, no `tauri` in that crate.
  - Bad: the command computes the discount and writes the file. Good:

```rust
#[tauri::command]
fn rename_project(id: u64, name: String, projects: State<'_, Projects>) -> Result<(), CommandError> {
    let name = ProjectName::parse(name)?; // check
    Ok(projects.rename(ProjectId(id), name)?) // call, map with `From`
}
```

- State is a type per subject (`Projects`, `Settings`), each with its own `app.manage`, not one large `AppState`.

## Checks

Only for a repository that wants them; the skill installs nothing.

- `clippy::too_many_lines` (pedantic) and `clippy::cognitive_complexity` (restriction: set it to `warn` by name), with thresholds in `clippy.toml`:

```toml
too-many-lines-threshold = 80 # default 100
cognitive-complexity-threshold = 15 # default 25
```

- A dependency in the wrong crate: a `cargo-deny` ban, run with `cargo deny check bans`. `wrappers` names every crate that may depend on it directly: the app crate and each crate that needs it itself, also third-party ones such as `tauri-plugin-*`.

```toml
[[bans.deny]]
crate = "tauri"
wrappers = ["my-app", "tauri-plugin-dialog"]
reason = "core crates work without Tauri"
```
