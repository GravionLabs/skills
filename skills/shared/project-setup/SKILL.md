---
name: project-setup
description: 'Set up a project: formatter, linter and test keys in .agents/config.json, dotfiles and pre-commit hook. Use for "/project-setup", "set up formatting or linting" or a new repository.'
disable-model-invocation: true
metadata:
  requires: detect-techstack, implementation
  opencode/autoinvoke: 'false'
---

User-invoked: `/project-setup [dry-run]`. Detects the stack, lets the user pick formatter and linter per language, writes only non-defaults. Paths are relative to this skill's directory; run the script from the project root.

## Steps

1. Dry run first (always, also without the `dry-run` argument). `Set-ProjectSetup.ps1` runs `detect-techstack` and prints the plan as JSON; nothing is written:

   ```powershell
   pwsh scripts/Set-ProjectSetup.ps1 -ProjectRoot .
   ```

2. Show the user, per entry of `languages`: the default (`default`), the detected tool (`detected`), and the `options`; the same per language for the linter under `languages[].lint` and the test command under `languages[].test`. Ask which to use per language (one question for all).
3. Governance, only when `governance.ask` is true (the `hint` of `detect-techstack`: ADR or spec folders exist without a `governance` key). Ask whether to enable it and show `governance.proposal` (`adrPaths`, `specMap`, `specMode: warn`). An existing `governance` key is shown (`governance.current`, `changedKeys`) and never replaced without the user's choice: `merge` keeps its values and adds the proposal, `replace` takes the proposal.
4. Run the dry run again with the answers, `-Choice 'ts=biome','py=custom'`, `-LintChoice 'ts=biome','py=pyright'` and `-TestChoice 'ts=jest'`; for `custom` add `-FormatCommand 'py=<cmd>' -CheckCommand 'py=<cmd>'`, `-LintCommand 'py=<cmd>'` resp. `-TestCommand 'py=<cmd>'` (optional `-TestTargeted 'py=<cmd with {files}>'`); governance with `-Governance enable|merge|replace`. `languages[].lint.entry` is what is written under `lint`. Show `languages[].entry` (what is written), `governance.entry`, `editorconfig.action` and `warnings`.
5. Tool in `warnings` (e.g. the first word of a `custom` command): report it, never install it. Ask whether to continue.
6. `dry-run` argument: stop here. Otherwise ask for confirmation, then repeat the same call with `-Apply`.
7. Report what was written: `format`, `lint`, `test` and `governance` (`written`, `unchanged`, `skipped: ...`) and `editorconfig.result`.
8. Base files (`.gitattributes`, `.gitignore`, pre-commit hook): dry run `pwsh scripts/Add-BaseFiles.ps1 -ProjectRoot .`, show `gitattributes`, `gitignore` and `hook` (incl. `hook.warnings`), ask for confirmation, then repeat with `-Apply`. `hook.action: delegate` means: run the skill `hook.skill`. Installed under `.agents/skills`: pass `-ImplementationDir .agents/skills/implementation`. With `lefthook.yml` the user runs `lefthook install` once.

9. Editor files, opt-in: ask whether to write them and for which editor (`vscode`, `zed` or `jetbrains`). Dry run `pwsh scripts/New-EditorConfig.ps1 -ProjectRoot . -Editor <editor>`, show `files` (`action`, `missing` of an existing file) and `notes` (skipped languages or frameworks), confirm, then repeat with `-Apply`.

## What is written

- `.agents/config.json`: only non-default choices, under `format`, `lint` and `test`, and `governance` with `-Governance`. Other keys and entries stay; `false` is respected. Fields: `schema/config.schema.json` of `implementation`.
- `.editorconfig` and the editor files of step 9: created when missing. An existing file is never changed: the plan shows the difference, the user merges by hand.
