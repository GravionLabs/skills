# After install

## What to commit

| Path                                 | Action                                                                                                                                                                                                                                                                                                                          |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `skills-lock.json`                   | commit (source and ref per skill; `npx skills update` and `npx skills check` read it)                                                                                                                                                                                                                                           |
| `.agents/skills/`, `.claude/skills/` | commit (instant context on clone). `.agents/skills/` holds the copies for OpenCode and Copilot; `.claude/skills/` links to them (copies on Windows)                                                                                                                                                                             |
| `.agents/config.json`                | commit (project config, see [project config](https://github.com/GravionLabs/skills/blob/main/site/usage/project-config.md)). A `.gitignore` line `.agents/*` without exceptions hides it and the installed skills: add `!.agents/skills/`, `!.agents/config.json` and `!.agents/lessons/` below it; the installer prints a note |

Updates: `/skills-manage update [-g]`, or `npx skills check` (exit 1 when an update exists, usable in CI), `npx skills update` (all) or `npx skills update <name>`.

## Global and project copies

A skill installed both globally (`-g`) and in the project may resolve to the global copy, depending on the client: OpenCode, for example, loaded `detect-techstack` from `~/.agents/skills/` although `.opencode/skills/` linked the project copy. An outdated global copy then wins silently. Keep the global copy current (`npx skills update -g`) or remove it. To see which copy is loaded, OpenCode prints the resolved path per skill with `opencode debug skill`.

## Delivery

`/skills-manage delivery` also offers the `deliver-loop` command: a launcher (`~/.local/bin/deliver-loop`, on Windows `deliver-loop.cmd` and `deliver-loop.ps1` in `%USERPROFILE%\.local\bin`). The loop needs Node 24 or newer: it runs `.mts` files with Node's built-in type stripping, there is no build step.

`scripts/Install-LoopShim.ps1` also removes the old `# >>> deliver-loop >>>` … `# <<< deliver-loop <<<` block from the shell profiles, because a function of the same name hides the launcher. That is a change to the user's own files with its own confirmation:

1. Before anything is written, run the dry run:

   ```powershell
   pwsh scripts/Install-LoopShim.ps1 -DryRun
   ```

2. Show the launcher `files[]` and every entry of `profiles[]` with `action: removed`.
3. Ask whether to install the launcher. On no, stop.
4. Only when a profile has `action: removed`: name those files and ask, as a separate question, whether to remove the block from them. A yes to the launcher does not cover it. No profile to change: no extra question.
5. Run the script. With `-SkipProfiles` it writes the launcher and touches no profile:

   ```powershell
   pwsh scripts/Install-LoopShim.ps1                  # profile change confirmed, or none needed
   pwsh scripts/Install-LoopShim.ps1 -SkipProfiles    # profile change declined
   ```

After a no, tell the user that the old function still hides the launcher until they remove the block themselves. When `pathHint` is set, `.local/bin` is not in `PATH`: relay it (the script never changes `PATH`).

Delivery runs through the `deliver` skill (`/deliver <nr>`, or `node scripts/deliver-loop.mts M<nnn>` for a set), harness-neutral. Settings live under `deliver` in `.agents/config.json`; the session needs `git`, `gh` and the verify commands of the repository's `AGENTS.md` (build, test, format, lint), read from its `## Commands` section.

With `poimen` on `PATH`, the installer's `notes` name `/poimen-setup`, which adds the runner `deliver-loop` and the labels of these skills to the poimen settings. Relay it and never run it: it writes outside the project and the user starts it. Without `poimen`, do not mention it.
