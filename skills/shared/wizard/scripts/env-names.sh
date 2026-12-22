#!/usr/bin/env bash
# Prints the variable names of .env and compose files, never a value.
# A file named *compose*.yml or *.yaml: the ${NAME} references and the uppercase keys.
# Any other file: the name before "="; the lines of a quoted or PEM multi-line value are skipped.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: env-names.sh <file>..." >&2
  exit 2
fi

for file in "$@"; do
  compose=0
  case "${file##*/}" in
    *compose*.yml | *compose*.yaml) compose=1 ;;
  esac
  LC_ALL=C awk -v compose="$compose" '
    NR == 1 { sub(/^\357\273\277/, "") }
    compose {
      rest = $0
      while (match(rest, /[$][{][A-Za-z_][A-Za-z0-9_]*/)) {
        print substr(rest, RSTART + 2, RLENGTH - 2)
        rest = substr(rest, RSTART + RLENGTH)
      }
      if (match($0, /^[ \t]*(-[ \t]+)?["\047]?[A-Z_][A-Z0-9_]*[ \t]*[=:]/) ||
          match($0, /^[ \t]*-[ \t]+[A-Z][A-Z0-9]*_[A-Z0-9_]*[ \t\r]*$/)) {
        name = substr($0, RSTART, RLENGTH)
        sub(/^[ \t]*(-[ \t]+)?["\047]?/, "", name)
        sub(/[ \t\r]*[=:]?[ \t\r]*$/, "", name)
        print name
      }
      next
    }
    open != "" {
      line = $0
      if (open == "\"" || open == "\140") gsub(/\\./, "", line)
      if (index(line, open)) open = ""
      next
    }
    match($0, /^[ \t]*(export[ \t]+)?[A-Za-z_][A-Za-z0-9_.-]*[ \t]*=/) {
      name = substr($0, 1, RLENGTH - 1)
      value = substr($0, RLENGTH + 1)
      sub(/^[ \t]*(export[ \t]+)?/, "", name)
      sub(/[ \t]+$/, "", name)
      sub(/^[ \t]+/, "", value)
      print name
      quote = substr(value, 1, 1)
      if (quote == "\"" || quote == "\047" || quote == "\140") {
        rest = substr(value, 2)
        if (quote != "\047") gsub(/\\./, "", rest)
        if (!index(rest, quote)) open = quote
      } else if (index(value, "-----BEGIN") && !index(value, "-----END")) {
        open = "-----END"
      }
    }
  ' < "$file"
done
