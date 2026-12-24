---
name: rs-build-cache
description: 'Set up and check kache, the Rust build cache shared by worktrees (shim, daemon, cleanup, copy-on-write). Use for "set up kache", "check the build cache", slow builds in new worktrees or a huge target/.'
---

Sets up [kache](https://github.com/kunobi-ninja/kache) on a machine and checks that new worktrees get their dependencies as copy-on-write clones. Paths to `scripts/` and `references/` are relative to this skill's directory.

## Prerequisites

- Rust toolchain via rustup; PowerShell 7+
- Setup writes to `~/.cargo/config.toml`, the shell profile and a login service: only when the user asked for the setup

## Instructions

### 1. Check

1. Run the check in the repository. It changes nothing and exits 1 on a ✗:

   ```powershell
   pwsh scripts/Test-BuildCache.ps1 -Path <repo> [-Json]
   ```

2. Everything ✓ → report and stop. If the user asked only for a check → report the findings with their fixes and stop.

### 2. Set up

3. kache missing → `cargo install kache --locked`. Take a version at least 7 days old (`--version <x.y.z>`); a project or machine rule on dependency age wins.
4. Show the changes with `kache init --check`, then apply them with `kache init -y`. It keeps backups and names them.
   - Windows: `kache init -y --no-service` (no login service without an explicit request).
   - Agents or loops that start through another shell than the login shell (for example `bash -lic` on a machine with zsh): run it once more as `SHELL=/bin/bash kache init -y`, else they build without the shim.
5. Let the daemon clean up `target/`:

   ```powershell
   kache config set --global cache.auto_clean_superseded_executables 2
   kache config set --global cache.auto_clean_idle_targets_days 7
   kache daemon start
   ```

6. Run the check again in a new shell. Terminals, agent sessions and servers that were already running keep the old `PATH` until they restart.

### 3. Copy-on-write

7. With kache: do not clone `target/` by hand. In a new worktree kache clones the dependency units itself and leaves out the workspace crates, which a clone could make wrong.
8. The check says the filesystem has no copy-on-write (ext4, NTFS) → kache still works, but every worktree costs full disk space. Name the option of a btrfs or XFS volume (Windows: a Dev Drive) that holds both the repositories and the cache; never move them unasked.
9. kache cannot be used on the machine and the user wants a warm `target/` → read `references/clone-target.md` first and follow it exactly: a plain clone can run the code of the other worktree.

## Gotchas

- One `target/` per worktree: no shared `CARGO_TARGET_DIR`, no symlinked `target/`. Builds wait for each other, and one worktree can run the code of another
- `rustc-wrapper` belongs in `~/.cargo/config.toml`, never in a repository: cargo fails where kache is missing, CI included
- A changed kache config ends the daemon cleanly; systemd does not restart it until the next `kache` call (`kache daemon start`)
- A low hit rate right after the setup is normal: the first build only fills the cache. Judge it by the first build of a second worktree at the same commit; for a miss `kache explain`
- The first edit in a new worktree can be slower than in an old one; the second is not
- Before deleting a `target/`: no process has files open in it, and `CACHEDIR.TAG` names cargo

Report: the check result per machine, what was changed, what needs a restart or a decision.
