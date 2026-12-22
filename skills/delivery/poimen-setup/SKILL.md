---
name: poimen-setup
description: 'Add the runner deliver-loop and the labels of the GravionLabs skills to the user''s poimen settings. Use for "/poimen-setup", "set up poimen for the skills", "poimen offers no runner".'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Writes the settings that [poimen](https://gravionlabs.github.io/poimen/guide/settings) needs for these skills into `~/.config/poimen/config.json`: poimen has no runner and none of our labels built in. Prerequisites: poimen 0.84.0 or newer on `PATH`, Node.js 22.18 or newer. Paths are relative to the skill directory.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

## Steps

1. Dry run; show its output to the user:

   ```powershell
   node scripts/setup.mts
   ```

   Exit 1: relay the reason and stop (`it changed in the meantime`: run it again). Never edit `config.json` by other means. `nothing to write` and no `differs`: stop.

2. Changes with the action `add` or `merge`: ask once whether to write all of them.
3. `runners (deliver-loop): differs`: the user has an own entry. Ask a separate question, with both entries, whether to replace it. The default is to keep it; a yes to step 2 does not cover it.
4. Run what was confirmed. A no to step 2 ends the skill, unless step 3 was the only question:

   ```powershell
   node scripts/setup.mts --apply                    # the own entry stays
   node scripts/setup.mts --apply --replace-runner   # only after a yes to step 3
   ```

5. Report what was written. When the command deliver-loop is not on `PATH`, say that `/skills-manage delivery` installs it.

## Gotchas

- A list in `config.json` replaces the default of poimen. An unset list is therefore written with poimen's defaults and ours; later changes of those defaults no longer reach the user.
- `warning: the file has comments`: relay it. poimen 0.84.0 ignores such a file as a whole. Never remove the comments yourself.
