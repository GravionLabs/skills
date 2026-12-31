# Tests that also run on Windows

Loaded by `SKILL.md` when the project has a Windows CI job.

- A test that needs Unix (paths such as `/run/x`, symlinks, signals, a Unix-only feature) gets `#[cfg(unix)]` on the whole test, not on single lines
- A helper behind `#[cfg(unix)]` is called only from tests behind `#[cfg(unix)]`: otherwise no test of the crate compiles on Windows. A helper that only gated tests use gets the gate too (`dead_code`)
- Compare `Path` values, not strings with `/`: `join` inserts `\`, `canonicalize` returns `\\?\…`
- Give `sh` a script as a file, not with `-c`: Git Bash changes backslashes and quotes in its arguments. `bash` may be the WSL launcher without a distribution, so probe it first (`echo ok`)
- The CI job runs `cargo test --no-fail-fast`: without it each run shows the failures of one test binary only
