## Checks

- Before a commit, run the tests of what you changed and format, lint and type check of the changed files. Leave the gate `check:changed` and the full suite to the checks of the pull request.
- Run it here only when the change is about these checks themselves or a person asks for it, once and never two at the same time.
- When a check of the pull request fails, run that test or step here before you push the fix.
- Never commit with `--no-verify`.
