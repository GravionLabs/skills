# Ratchet runner

`node scripts/run-ratchets.mts [--dir <d>] [--only <name>] [--workers <n>] [--init | --prune | --fix]`

- Discovers `check-<name>-ratchet.mts` in `--dir` (default `scripts/ratchets`, relative to the working directory) and runs each with `node`.
- Runs them in parallel, at most `--workers` at a time (default: the CPU count, at most 4).
- Prints one block per script, after the script ended, so output never interleaves:

  ```
  === ratchet <name>: ok | FAILED (exit <n>) ===
  <stdout and stderr of the script>
  ```

  The block of a failing script carries the text of `baseline.mts`, which names the fix (fix the violation, or `--prune`; a grown baseline is never accepted from the branch).

- The last lines give `x/y ratchets passed` and the failed names.
- `--only <name>` runs one ratchet (`foo` for `check-foo-ratchet.mts`; the full file name works too).
- `--init`, `--prune` and `--fix` are passed to every script that runs (`--fix` keeps the comparison with the base). A script forwards them to `baseline.mts`. Not combinable.

## Flags

- `--init`: write the baseline from the current violations (first setup only). It fails when the baseline file exists: lower it with `--prune`; to replace it, delete the file first (the comparison with the base branch judges the new one).
- `--prune`: remove stale entries and lower counts. It never adds an entry or raises a count, and exits 1 when new violations exist.
- `--fix`: like `--prune` for the gate. It lowers stale baselines, names the files it changed and exits 1 ("commit these files and run the gate again": a passing step prints nothing, so a pass would hide the uncommitted files); the second run is green. It never adds an entry or raises a count. With `CI` set it writes nothing and a stale baseline fails.
- `--current <file>` (`baseline.mts` only): read the violations from a file instead of stdin.

## Comparison with the base branch

The runner hands the base to every script as `RATCHET_BASE`; `baseline.mts` compares its baseline file with the same file at `git merge-base <base> HEAD` (scripts copied before this change need no edit).

- An entry the base lacks, or a count above the base, fails and names the entries. The check stays red: the owner merges an intended growth by hand.
- A baseline file that does not exist at the base passes (a new ratchet with its first baseline).
- A key under a path the diff renamed (`git diff -M`) is compared with its old key, so moving a file is no growth.
- Base: `--base <ref>`, else `origin/$GITHUB_BASE_REF`, else `DELIVER_BASE`, `deliver.base` of `.agents/config.json`, `origin/release/next`, `origin/HEAD` (the first that exists). No base or no merge base (a shallow clone): the run fails and names the missing fetch; CI checks out with `fetch-depth: 0`.
- `--init`, `--prune` and a release pull request (`GITHUB_HEAD_REF` starts with `release/`) run without the comparison.

Exit codes: 0 all passed, 1 at least one script failed, 2 usage error (unknown flag, missing directory, no script, unknown `--only`).

## Writing a script

Copy `templates/check-example-ratchet.mts` to `scripts/ratchets/check-<rule>-ratchet.mts`. It prints nothing itself: it computes the violations, pipes them into `baseline.mts` with the flags it received, and exits with its status.
