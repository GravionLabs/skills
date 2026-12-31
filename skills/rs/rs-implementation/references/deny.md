# cargo-deny

`templates/deny.toml` goes next to the workspace `Cargo.toml` (in a Tauri app: `src-tauri/deny.toml`). `cargo deny check` needs the network for the advisory database.

- Ignore an advisory only when it is not reachable or no fix exists. The entry is a table with `id`, `reason` (why it is safe and what ends the ignore) and `expiry`, never a bare string; the template has an example
- Remove an ignore that is reported as unused
- A new license is added to `allow` after a review, never by an exception per crate without a comment
