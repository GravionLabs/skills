---
name: rs-build-cache
description: 'Set up and check kache, the Rust build cache shared by worktrees (shim, daemon, copy-on-write). Use for "set up kache", "check the build cache", "limit concurrent cargo builds", slow builds in new worktrees or a huge target/.'
---

Sets up [kache](https://github.com/kunobi-ninja/kache) on a machine and checks that new worktrees get their dependencies as copy-on-write clones. Paths to `scripts/` are relative to this skill's directory.

## Prerequisites

- Setup writes to `~/.cargo/config.toml`, the shell profile and a login service: only when the user asked for the setup

## Instructions

### 1. Check

1. Run the check in the repository. It changes nothing and exits 1 on a ✗:

   ```powershell
   pwsh scripts/Test-BuildCache.ps1 -Path <repo> [-Json]
   ```

2. Everything ✓ → report and stop. If the user asked only for a check → report the findings with their fixes and stop.

### 2. Set up

3. Apply the fix that each ✗ and ! line names. Install a kache version at least 7 days old (`--version <x.y.z>`); a project or machine rule on dependency age wins.
4. Before `kache init -y`, show its changes with `kache init --check`. It keeps backups and names them. Windows: `kache init -y --no-service` (no login service without an explicit request).
5. Run the check again in a new shell. Terminals, agent sessions and servers that were already running keep the old `PATH` until they restart.

### 3. Copy-on-write

6. Never clone or link a `target/` by hand, with or without kache: cargo takes the workspace crates of the clone as fresh and runs the code of the other worktree. In a new worktree kache clones the dependency units itself.
7. The check says the filesystem has no copy-on-write (ext4, NTFS) → kache still works, but every worktree costs full disk space. Name the option of a btrfs or XFS volume (Windows: a Dev Drive) that holds both the repositories and the cache; never move them unasked.

### 4. Limit concurrent builds

Only when the user asks for it. [cargo-slots](scripts/cargo-slots.mts) is a `cargo` shim that lets 2 builds run at once on the machine; further ones wait. Linux and macOS, `node` 22.18 or newer on the `PATH`.

8. Set up:

   ```sh
   mkdir -p ~/.local/lib/cargo-slots
   cp scripts/cargo-slots.mts ~/.local/lib/cargo-slots/
   chmod +x ~/.local/lib/cargo-slots/cargo-slots.mts
   ln -sf cargo-slots.mts ~/.local/lib/cargo-slots/cargo
   ```

   Then put `export PATH="$HOME/.local/lib/cargo-slots:$PATH"` at the end of the shell profiles, after the lines of kache, and run the check in a new shell. Settings, only when they differ from the defaults, in `~/.config/gravionlabs/cargo-slots.json`:

   ```json
   { "slots": 2, "memoryMax": "16G" }
   ```

   `slots` is 2 by default. `memoryMax` (Linux, none by default) runs each build in a systemd scope of its own with this limit and no swap.

9. Remove: delete that `PATH` line and `~/.local/lib/cargo-slots/`.

## Gotchas

- cargo-slots: a build called by path (`~/.cargo/bin/cargo`, `$CARGO` in a build script) is not limited
- cargo-slots with `memoryMax`: a kache daemon that a build starts belongs to its scope and limit; run it as a service

- `rustc-wrapper` belongs in `~/.cargo/config.toml`, never in a repository: cargo fails where kache is missing, CI included
- A changed kache config ends the daemon cleanly; systemd does not restart it until the next `kache` call (`kache daemon start`)
- A low hit rate right after the setup is normal: the first build only fills the cache. Judge it by the first build of a second worktree at the same commit; for a miss `kache explain`
- The first edit in a new worktree can be slower than in an old one; the second is not
- Before deleting a `target/`: no process has files open in it, and `CACHEDIR.TAG` names cargo

Report: the check result per machine, what was changed, what needs a restart or a decision.
