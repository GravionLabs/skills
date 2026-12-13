# /context-statusline

## Usage

`/context-statusline [-Client claude|copilot|all] [-Force] [-Uninstall] [-NoContextWarning] [-WhatIf]`

Runs `pwsh scripts/Install-Statusline.ps1` with the given parameters. Without arguments it installs for Claude Code.

## Arguments and flags

- `-Client claude|copilot|all`: client to configure (default `claude`). Copilot CLI gets the status line and, unless `-NoContextWarning`, the `postToolUse` context warning hook and the `sessionStart` hand-off hook (both experimental).
- `-Force`: replace a `statusLine` you set yourself.
- `-NoContextWarning`: register neither the context warning hook nor the hand-off hook.
- `-Uninstall`: remove only the entries of this skill (status line, hooks, copies of older versions).
- `-WhatIf`: show what would change, write nothing.
- `help` (or `--help`, `-h`): print this text.

What you get:

- Status line (`statusline.mjs`): `user@host:dir`, model, `ctx:<pct>% (<used>k/<size>k)`, `(git branch)`, `5h:<pct>% 7d:<pct>%`. Null or missing fields are skipped.

- Context warning hook (`context-warning.sh`, bash): `UserPromptSubmit` on Claude Code, `postToolUse` on Copilot CLI. At `CONTEXT_WARN_TOKENS` (default 150000 for every window size) the user sees a hint and the model is told to hand off and `/clear`: with the `handoff` skill installed it names `/handoff`, else a short hand-off and `/clear` (or `/compact`); the next warning needs `CONTEXT_WARN_STEP` (default 100000) more tokens. `CONTEXT_WARN_DEBUG=1` prints notes on stderr.

- Hand-off hook (`handoff-offer.sh`, bash): `SessionStart` on Claude Code, `sessionStart` on Copilot CLI (experimental: not verified live). A new session (not a resumed or compacted one) is told the path of the newest `handoff-*.md` in the OS temp directory whose `Directory:` is the current one, younger than `CONTEXT_HANDOFF_MAX_AGE_HOURS` (default 24), once; it asks you whether to continue from it. The content is not loaded.

Requires Node >= 22 and PowerShell 7+. The script runs on every refresh: no network, always exit 0.

## Examples

- `/context-statusline -WhatIf`: preview the change for Claude Code.
- `/context-statusline`: install for Claude Code.
- `/context-statusline -Client all`: install for Claude Code and Copilot CLI.
- `/context-statusline -Force`: replace your own status line entries.
- `/context-statusline -Uninstall`: remove the entries again.

## Config

Settings (status lines and the hooks) are written, not read from `.agents/config.json`: Claude Code `~/.claude/settings.json`; Copilot CLI `~/.copilot/settings.json` (or `$COPILOT_HOME/settings.json`). A `settings.json.bak-<timestamp>` is written first, other keys are kept. Restart the client to see the lines.

## See also

- `npx skills update` refreshes the scripts (the settings point at the installed skill, no copy).
- Docs: https://github.com/GravionLabs/skills/blob/main/site/usage/statusline.md
