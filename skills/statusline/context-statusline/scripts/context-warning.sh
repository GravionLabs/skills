#!/usr/bin/env bash
# UserPromptSubmit (Claude Code) and postToolUse (Copilot CLI) hook: warn when the session context is large, because every request re-reads it.
# Reads the context size of the last request from the transcript (input + cache read + cache write).
# Copilot CLI: postToolUse carries sessionId but no transcriptPath, so the hook reads
# ${COPILOT_HOME:-~/.copilot}/session-state/<sessionId>/events.jsonl (also what agentStop sends as transcriptPath);
# the last session.usage_record gives inputTokens, which already includes cache reads and writes.
# CONTEXT_WARN_TOKENS is the threshold (default 150000, whatever the window size; an explicit valid value wins).
# CONTEXT_WARN_STEP (default 100000) is the growth before the next warning. With the handoff skill installed the warning
# names /handoff (handoff-offer.sh offers that file to the next session). Never blocks: every path exits 0; no network.
# Token counts are read from the last transcript line holding a usage object (one JSON object per line, spaces after
# colons allowed). Payload parsing: hook-lib.sh.
# CONTEXT_WARN_DEBUG=1 prints a one-line note on stderr when payload or transcript cannot be parsed; silent otherwise.

threshold="${CONTEXT_WARN_TOKENS:-}"
step="${CONTEXT_WARN_STEP:-100000}"
# a non-numeric, empty or overlong (> 9 digits) value falls back to the default; leading zeros are read as decimal
case "$threshold" in *[!0-9]*) threshold="" ;; esac
case "$step" in ''|*[!0-9]*) step=100000 ;; esac
if [ ${#threshold} -gt 9 ]; then threshold=""; elif [ -n "$threshold" ]; then threshold=$((10#$threshold)); fi
[ ${#step} -le 9 ] && step=$((10#$step)) || step=100000
payload="$(cat 2>/dev/null || true)"

note() { [ -n "${CONTEXT_WARN_DEBUG:-}" ] && printf 'context-warning: %s\n' "$*" >&2; return 0; }

lib="${BASH_SOURCE[0]%/*}"; [ "$lib" != "${BASH_SOURCE[0]}" ] || lib=.
. "$lib/hook-lib.sh" 2>/dev/null || { note "hook-lib.sh not found"; exit 0; }

# Is the handoff skill installed for this client: in the user skills or in a project directory at or above cwd?
has_handoff() {
  local home dir d
  home="$(user_home)"
  local -a names
  if [ "$host" = copilot ]; then
    names=(.agents .github .claude)
    [ -f "${COPILOT_HOME:-$home/.copilot}/skills/handoff/SKILL.md" ] && return 0
    [ -f "$home/.agents/skills/handoff/SKILL.md" ] && return 0
    [ -f "$home/.claude/skills/handoff/SKILL.md" ] && return 0
  else
    names=(.claude)
    [ -f "$home/.claude/skills/handoff/SKILL.md" ] && return 0
  fi
  dir="${J_cwd//\\//}"
  while [ -n "$dir" ]; do
    for d in "${names[@]}"; do [ -f "$dir/$d/skills/handoff/SKILL.md" ] && return 0; done
    case "$dir" in */*) dir="${dir%/*}" ;; *) break ;; esac
  done
  return 1
}

parse_payload "$payload"
transcript="$J_transcript"; session="$J_session"
host=claude
if [ -z "$transcript" ] && [ -z "$session" ] && { [ -n "$J_ctranscript" ] || [ -n "$J_csession" ]; }; then
  host=copilot
  session="$J_csession"
  transcript="$J_ctranscript"
  if [ -z "$transcript" ] && [[ "$session" =~ ^[A-Za-z0-9_-]+$ ]]; then
    transcript="${COPILOT_HOME:-$(user_home)/.copilot}/session-state/$session/events.jsonl"
  fi
fi
[ -n "$transcript" ] || { note "no transcript_path in payload"; exit 0; }
[ -r "$transcript" ] || { note "transcript not readable: $transcript"; exit 0; }
[ -n "$session" ] || session="unknown"

# the last 2 MB hold the newest requests, however long the session is
if [ "$host" = copilot ]; then
  line="$(tail -c 2000000 "$transcript" 2>/dev/null | grep -a '"session.usage_record"' | tail -n 1)"
else
  line="$(tail -c 2000000 "$transcript" 2>/dev/null | grep -a '"cache_read_input_tokens"' | tail -n 1)"
fi
[ -n "$line" ] || { note "no usage line in transcript"; exit 0; }

num() { printf '%s' "$line" | grep -oE "\"$1\"[[:space:]]*:[[:space:]]*[0-9]+" | head -n 1 | grep -o '[0-9]*$'; }
if [ "$host" = copilot ]; then
  a="$(num inputTokens)"; b=0; c=0 # inputTokens already includes cacheReadTokens and cacheWriteTokens
else
  a="$(num input_tokens)"; b="$(num cache_read_input_tokens)"; c="$(num cache_creation_input_tokens)"
fi
ctx=$(( ${a:-0} + ${b:-0} + ${c:-0} )) 2>/dev/null || { note "unreadable token counts"; exit 0; }

[ -n "$threshold" ] || threshold=150000

state="${TMPDIR:-/tmp}/$host-context-warning-${session//[^A-Za-z0-9_-]/_}"

if [ "$ctx" -lt "$threshold" ]; then
  rm -f "$state" 2>/dev/null
  exit 0
fi

last=0
[ -r "$state" ] && last="$(cat "$state" 2>/dev/null)"
case "$last" in ''|*[!0-9]*) last=0 ;; esac
if [ "$last" -gt 0 ] && [ "$ctx" -lt $(( last + step )) ]; then
  exit 0
fi

printf '%s' "$ctx" > "$state" 2>/dev/null

if has_handoff; then
  advice='run /handoff, then /clear: a fresh session in this directory is offered the file.'
else
  advice='write a short hand-off, then /clear (or /compact) and resume.'
fi
msg="$(printf 'Context is %sk tokens (limit %sk). Finish the current step, %s' "$(( ctx / 1000 ))" "$(( threshold / 1000 ))" "$advice")"
if [ "$host" = copilot ]; then
  printf '{"systemMessage":"%s","additionalContext":"%s","hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"%s"}}\n' "$msg" "$msg" "$msg"
else
  printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"%s"}}\n' "$msg" "$msg"
fi
exit 0
