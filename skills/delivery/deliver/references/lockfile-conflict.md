# Lockfile conflict

A conflict in a lockfile is never merged by hand: resolve the manifest (`package.json`, `Cargo.toml`, …) first, keeping both sides' changes; take the lockfile of the base (`git checkout --theirs <lockfile>`: during `git merge origin/<base>` theirs is the base); regenerate it with the package manager; commit the merge. Then run the verify commands as after any change.
