#Requires -Version 7.0
<#
.SYNOPSIS
  Prints the variable names of .env and compose files, never a value.
.DESCRIPTION
  A file named *compose*.yml or *.yaml: the ${NAME} references and the uppercase keys.
  Any other file: the name before "="; the lines of a quoted or PEM multi-line value are skipped.
  Same rules as env-names.sh.
.EXAMPLE
  pwsh scripts/Get-EnvNames.ps1 .env .env.local
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory, ValueFromRemainingArguments)]
  [string[]] $Path
)

$ErrorActionPreference = 'Stop'

foreach ($file in $Path) {
  $compose = (Split-Path $file -Leaf) -like '*compose*.y*ml'
  $open = ''
  foreach ($line in Get-Content -LiteralPath $file) {
    if ($compose) {
      foreach ($reference in [regex]::Matches($line, '\$\{([A-Za-z_][A-Za-z0-9_]*)')) {
        $reference.Groups[1].Value
      }
      if ($line -cmatch '^\s*(?:-\s+)?["'']?([A-Z_][A-Z0-9_]*)\s*[=:]' -or
        $line -cmatch '^\s*-\s+([A-Z][A-Z0-9]*_[A-Z0-9_]*)\s*$') {
        $Matches[1]
      }
      continue
    }
    if ($open) {
      $text = $open -in '"', '`' ? ($line -replace '\\.') : $line
      if ($text.Contains($open)) { $open = '' }
      continue
    }
    if ($line -notmatch '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=\s*(.*)$') { continue }
    $name, $value = $Matches[1], $Matches[2]
    $name
    if ($value -match '^["''`]') {
      $quote = $value.Substring(0, 1)
      $rest = $value.Substring(1)
      if ($quote -ne "'") { $rest = $rest -replace '\\.' }
      if (-not $rest.Contains($quote)) { $open = $quote }
    }
    elseif ($value.Contains('-----BEGIN') -and -not $value.Contains('-----END')) {
      $open = '-----END'
    }
  }
}
