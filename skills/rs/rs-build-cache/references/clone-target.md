# Clone `target/` by hand (without kache)

A copy-on-write (CoW) clone copies only the file entries. Both trees share the disk blocks until one side writes a block, so a clone of many GB takes seconds and almost no space. APFS, btrfs, XFS and ReFS can do it; ext4 and NTFS cannot.

## The danger

Cargo decides by modification time. A clone carries the workspace crates of the donor. If the sources of the new worktree are older than these artifacts, cargo takes them as fresh and **runs the code of the donor** without a message (reproduced with cargo 1.98 and 1.100). Step 3 prevents it; never leave it out.

## Steps

1. The donor is a worktree of the same repository and toolchain with a finished build, and no cargo process runs in it. The new worktree has no `target/`.
2. Clone, in the workspace directory (where `target/` belongs). The Linux form fails when the filesystem cannot clone; then build cold, do not fall back to a full copy:

   ```powershell
   cp -Rc <donor>/target <new>/target                   # macOS
   cp -a --reflink=always <donor>/target <new>/target   # Linux
   ```

3. Make every source newer than the clone, in the root of the new worktree. The workspace crates compile again, the dependencies stay:

   ```powershell
   git ls-files -z --cached --others --exclude-standard | xargs -0 touch -c
   ```

4. Ignored files that a build script or `include_str!` reads (generated code, a built frontend) are not in that list: touch them too, or run `cargo clean -p <crate>` for the crate that reads them.

Never clone into a worktree that already has a `target/`, and never replace the clone with a symlink.
