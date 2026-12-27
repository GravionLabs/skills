## Checks

- Before a commit, run the tests of what you changed and format, lint and type check of the changed files. Leave the gate `check:changed` and the full suite to the checks of the pull request.
- Run it here only when the change is about these checks themselves or a person asks for it, once and never two at the same time.
- When a check of the pull request fails, run that test or step here before you push the fix.
- The gate formats, lints, typechecks and tests the changed files and runs the ratchets.
- A pass is cached: an unchanged tree is not checked again. `--base=<ref>` sets the base for stacked work; `GATE_MAX_WORKERS` limits the workers.
- Never commit with `--no-verify`.
- Run the gate in the foreground with a timeout. Failures are printed in full; success prints nothing.
