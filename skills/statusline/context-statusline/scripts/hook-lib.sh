# shellcheck shell=bash
# Sourced by context-warning.sh and handoff-offer.sh: payload parsing and the home directory.
# The payload is parsed with jq when present, else with a bash JSON string scanner (no required dependency);
# both handle escapes, pretty-printed payloads, spaces after colons and any field order.

jdecode() { # jdecode <string body>: JD = decoded JSON string (\001 and \002 stand for \\ and \")
  local x="$1"
  x=${x//'\n'/$'\n'}; x=${x//'\t'/$'\t'}; x=${x//'\r'/$'\r'}; x=${x//'\/'/"/"}
  x=${x//$'\002'/'"'}; JD=${x//$'\001'/'\'}
}
# Home directory: on Windows (Git Bash/MSYS/Cygwin) from USERPROFILE as /c/... path, since HOME may differ; else $HOME.
user_home() {
  case "$(uname -s 2>/dev/null)" in
    MINGW*|MSYS*|CYGWIN*)
      if [ -n "${USERPROFILE:-}" ]; then
        local up="${USERPROFILE//\\//}" drive
        if [[ "$up" =~ ^([A-Za-z]):(.*)$ ]]; then
          drive="$(printf '%s' "${BASH_REMATCH[1]}" | tr 'A-Z' 'a-z')"
          up="/$drive${BASH_REMATCH[2]}"
        fi
        printf '%s' "${up%/}"; return 0
      fi ;;
  esac
  printf '%s' "$HOME"
}

jsonscan() { # jsonscan <json>: sets the J_* variables from the first "key": "string" pairs (keys outside strings)
  local rest between str prev="" have=0
  rest=${1//'\\'/$'\001'}; rest=${rest//'\"'/$'\002'}
  while :; do
    between="${rest%%\"*}"
    [ ${#between} -eq ${#rest} ] && break
    rest="${rest:${#between}+1}"
    str="${rest%%\"*}"
    [ ${#str} -eq ${#rest} ] && break
    rest="${rest:${#str}+1}"
    if [ "$have" = 1 ] && [[ "$between" =~ ^[[:space:]]*:[[:space:]]*$ ]]; then
      have=0
      case "$prev" in
        transcript_path) [ -n "$J_transcript" ] || { jdecode "$str"; J_transcript="$JD"; } ;;
        session_id) [ -n "$J_session" ] || { jdecode "$str"; J_session="$JD"; } ;;
        transcriptPath) [ -n "$J_ctranscript" ] || { jdecode "$str"; J_ctranscript="$JD"; } ;;
        sessionId) [ -n "$J_csession" ] || { jdecode "$str"; J_csession="$JD"; } ;;
        cwd) [ -n "$J_cwd" ] || { jdecode "$str"; J_cwd="$JD"; } ;;
        source) [ -n "$J_source" ] || { jdecode "$str"; J_source="$JD"; } ;;
        hook_event_name) [ -n "$J_event" ] || { jdecode "$str"; J_event="$JD"; } ;;
      esac
    else
      prev="$str"; have=1
    fi
  done
}

parse_payload() { # parse_payload <json>: J_transcript, J_session (Claude Code), J_ctranscript, J_csession (Copilot CLI), J_cwd, J_source, J_event
  J_transcript=""; J_session=""; J_ctranscript=""; J_csession=""; J_cwd=""; J_source=""; J_event=""
  if command -v jq >/dev/null 2>&1; then
    J_transcript="$(printf '%s' "$1" | jq -r '.transcript_path // empty' 2>/dev/null)"
    J_session="$(printf '%s' "$1" | jq -r '.session_id // empty' 2>/dev/null)"
    J_ctranscript="$(printf '%s' "$1" | jq -r '.transcriptPath // empty' 2>/dev/null)"
    J_csession="$(printf '%s' "$1" | jq -r '.sessionId // empty' 2>/dev/null)"
    J_cwd="$(printf '%s' "$1" | jq -r '.cwd // empty' 2>/dev/null)"
    J_source="$(printf '%s' "$1" | jq -r '.source // empty' 2>/dev/null)"
    J_event="$(printf '%s' "$1" | jq -r '.hook_event_name // empty' 2>/dev/null)"
  else
    jsonscan "$1"
  fi
}
