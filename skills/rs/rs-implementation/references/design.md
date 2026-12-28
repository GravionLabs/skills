# Rust design

Loaded by `SKILL.md`. Adds to `implementation` `references/design.md`; a convention of the project wins over both.

## Crates and modules

- The crate is the hard border, the module the soft one. Cut a crate for a surface of its own, for other dependencies (`users-db` when only that part needs `sqlx`) or for build time; not one per type.
- A module is a subject with its types, functions and errors (`invoice.rs`), not a kind of item (`models.rs`, `utils.rs`).
- `pub(crate)` for what only the same crate uses.

## Types and traits

- Identifiers are newtypes: `fn assign(user: UserId, task: TaskId)`.
- A rule is a plain `fn` that takes values, the time included, without I/O and `async`: `fn is_due(invoice: &Invoice, today: Date) -> bool`. Its unit tests call it directly and cover its cases, also in a project whose tests all open a database. The real database is only for the access, in clearly fewer tests that do not repeat these cases.
- The flow around it reads, calls the rule and writes. A trait needs two implementations or a real seam (database, network, clock); a flow that needs a fake takes it in that one function (`fn remind(invoices: &impl DueInvoices, today: Date)`), with only the methods it calls. No generic parameters through the whole crate (`struct App<S: Store, C: Clock>`) for a test.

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
