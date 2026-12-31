---
name: skills-manage
description: 'Install the GravionLabs skill groups matching the detected stack, into the project or globally (-g), or update installed skills. Use for "install the skills", "update the skills".'
disable-model-invocation: true
metadata:
  requires: deliver, detect-techstack
  opencode/autoinvoke: 'false'
---

# skills-manage

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

`scripts/Install-Skills.ps1` resolves the skill groups a project needs and installs their skills with `npx skills add GravionLabs/skills --skill …`. PowerShell 7+ is required. Run from the project root.

## Slash usage

`/skills-manage` (detect and propose), `/skills-manage ts py` (named groups, no detection), `/skills-manage core -g` (user-wide), `/skills-manage dry-run ...` (print the commands only), `/skills-manage update [-g]` (update installed skills, then propose new group members). Mapping: `dry-run` is `-DryRun`, `-g` is `-Global`, remaining words are `-Groups` (comma-separated on the command line: `-Groups ts,py`). What a group brings: the `wouldInstall` of its dry run.

## Steps

1. Always run a dry run first and show the user the proposal (`groups`, `wouldInstall`, `skipped`, `commands`, `notes`):

   ```powershell
   pwsh scripts/Install-Skills.ps1 -DryRun                    # detect, propose
   pwsh scripts/Install-Skills.ps1 -DryRun -Groups ts,py      # explicit groups
   pwsh scripts/Install-Skills.ps1 -DryRun -Groups core -Global
   ```

2. Ask for confirmation. Never install without it, even when the groups were named in the slash command.
3. Run the same command without `-DryRun`. The result lists `installed`, `skipped` (already present in the target scope), `failed`, `dependencies` and `notes`. Tell the user what was installed, which dependencies came along, and any failure.
4. Relay `missingRequirements` (per installed skill, the required skills that are not installed; offer to install their groups), the `notes` and follow [after install](references/after-install.md): what to commit. The `deliver-loop` launcher there: dry run first, and removing the old block from shell profiles needs its own confirmation.

5. After a project install (not `-g`) that brought the `shared` group (or already had `project-setup`): ask whether to run `/project-setup` (formatter, linter, base files, `.editorconfig`). On yes, load the `project-setup` skill and run it, no logic here. On no, say it runs later with `/project-setup`. Never run it unasked.

## Update

`/skills-manage update [dry-run] [<group>...] [-g]` (`-Update`): `pwsh scripts/Install-Skills.ps1 -Update -DryRun [-Global]` runs `npx skills check` and shows its output as `check`. Ask for confirmation, then run it without `-DryRun`: `npx skills update` runs, then the script starts itself in a new process (refreshed `groups.json`) and lists the skills new in the installed groups as `newMembers` and the lacking requirements as `missingRequirements`. Offer them: dry run and confirmation as for an install, `-Groups <groups>` without `-Update`.

## Gotchas

- A `detect-techstack` found only in the project is repository code: the script runs it only with `-TrustProject`. Ask the user before you pass it in a repository they do not trust.
- Every parameter and every key of the JSON result: `Get-Help scripts/Install-Skills.ps1 -Full`.
- Do not install tools for the user without asking. The skills CLI sends anonymous telemetry; `DISABLE_TELEMETRY=1` turns it off.
