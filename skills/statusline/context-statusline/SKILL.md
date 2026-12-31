---
name: context-statusline
description: '/context-statusline: install a status line (model, context %, git branch, limits) for Claude Code or Copilot CLI, plus a context warning hook. Use for "show context usage in the status line".'
disable-model-invocation: true
metadata:
  requires: handoff
  opencode/autoinvoke: 'false'
---

# context-statusline

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Claude Code (status line, context warning hook) and GitHub Copilot CLI (status line and context warning hook, experimental). A Node script and an installer that points the client settings at them.

## Install

```powershell
pwsh scripts/Install-Statusline.ps1 -WhatIf     # show what would change
pwsh scripts/Install-Statusline.ps1             # install for Claude Code (default)
```

Restart Claude Code to see the line. Other clients, the flags, what the status line and the two hooks show and their variables: `references/help.md`. Details (paths, migration): https://github.com/GravionLabs/skills/blob/main/site/usage/statusline.md.

## Rules

- Use the installer, never hand-edit `settings.json`.
- Copilot CLI sends no `rate_limits` (the `5h`/`7d` part stays empty). OpenCode has no equivalent.
