---
name: wizard
description: 'Script walking a human through steps only they can take (GitHub App, CI secrets). Not for steps the agent can do itself. Use for "write a setup wizard" or "walk me through the setup".'
---

A wizard is a script that walks a human through a manual procedure: one stage per step, the URL opened, the value captured, written to `.env` or a GitHub secret, a confirmation before anything irreversible. The UX is solved in the templates; your job is to scope the procedure and author its stages. Paths to `scripts/` and `templates/` are relative to this skill's directory.

Do not use it for steps the agent can run itself (a CLI call, a file edit, `gh secret set` with a value it already has). Only the steps that need the human's browser, account or clipboard belong in a wizard.

## Steps

1. Scope the procedure from the repository first, do not ask cold:
   - Setup: `.env.example`, README, framework config, and every `secrets.*` and `vars.*` reference in `.github/workflows/*` (each is a value a stage must produce).
   - `.env`, `.env.*` (not `.env.example`), `docker-compose*` and `compose*.yml` can hold values: never open, print or search them. Take the names only, with the files as arguments:
     - bash: `bash scripts/env-names.sh .env docker-compose.yml`
     - PowerShell: `pwsh scripts/Get-EnvNames.ps1 .env docker-compose.yml`
   - Migration or cutover: current state, target state and the irreversible actions between them.
2. Show the user the ordered stages with, per captured value: where the human gets it, where it is written (`.env`, a GitHub secret, both, nowhere) and whether it is secret. Confirm; the user may add, drop or reorder.
3. Map each stage to a concrete path ("Settings → Developers → API keys → copy"). Never invent UI steps: where you do not know the current UI or the command, check the docs or ask the user.
4. Author the wizard: copy `templates/wizard.sh` (bash; macOS, Linux, WSL) or `templates/wizard.ps1` (Windows, PowerShell 7+) to the target path, replace the example stage with one stage per step, set the stage total. Offer both when the team works on both. Never edit the library between the `BEGIN` and `END wizard library` markers.
5. Verify and hand off: `bash -n` and `shellcheck` for the `.sh`, PSScriptAnalyzer for the `.ps1`. Do not run it end to end (it opens browsers and waits for input). Trace it: every value of step 2 is captured and lands where step 2 said, and every secret name matches a `secrets.*` reference exactly. Tell the user how to run it.

## Rules

- Open the URL before asking for its value.
- Secret values use `ask_secret` (`.ps1`: `Read-SecretValue`), everything else `ask` (`Read-Value`).
- Write every persisted value to `.env` (make sure `.env` is gitignored) and set only the secrets CI needs.
- `confirm` before any irreversible action (delete, rotate, cut over).
- One focused task per stage.
- A wizard is ephemeral by default (scratch path, deleted after the run). Commit it only when the user wants a repeatable setup path, and link it from the README.
