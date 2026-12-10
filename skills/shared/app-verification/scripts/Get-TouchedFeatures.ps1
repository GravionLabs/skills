<#
.SYNOPSIS
  Prints the features of a verify-<app> skill that the changed files touch, as JSON.
.DESCRIPTION
  The entries of Get-FeatureMap.ps1 (`name`, `file`, `source`) with a `source` that matches a changed file,
  in the same order; no match prints []. A source with wildcards is a glob over the whole path: `*` and `?`
  stay inside one folder, `**` crosses folders, `{a,b}` is one of both. A source without wildcards is that
  file or everything below that folder. Matching is case-sensitive.
  Exit 0, or the exit code and line of Get-FeatureMap.ps1 when it fails.
.PARAMETER Path
  Folder of the verify-<app> skill.
.PARAMETER Files
  Changed files, relative to the repository root; separate arguments or comma-separated.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Path,
  [Parameter(Mandatory)][AllowEmptyCollection()][AllowEmptyString()][string[]]$Files,
  # `pwsh <script> -Files a b` binds only `a` to -Files
  [Parameter(ValueFromRemainingArguments, DontShow)][string[]]$MoreFiles = @()
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function ConvertTo-PathRegex([string]$source) {
  $glob = ($source -replace '\\', '/' -replace '^(\./|/)+', '').TrimEnd('/')
  $braces = 0
  $regex = -join @(foreach ($token in [regex]::Matches($glob, '\*\*/|\*\*|.')) {
      switch -CaseSensitive ($token.Value) {
        '**/' { '(?:.*/)?' }
        '**' { '.*' }
        '*' { '[^/]*' }
        '?' { '[^/]' }
        '{' { $braces++; '(?:' }
        '}' { if ($braces) { $braces--; ')' } else { '\}' } }
        ',' { if ($braces) { '|' } else { ',' } }
        default { [regex]::Escape($_) }
      }
    })
  if ($glob -notmatch '[*?{]') { $regex += '(?:/.*)?' }
  "\A$regex\z"
}

$json = & (Join-Path $PSScriptRoot 'Get-FeatureMap.ps1') -Path $Path
if ($LASTEXITCODE) {
  $json
  exit $LASTEXITCODE
}

$changed = @((@($Files) + @($MoreFiles)) -split ',' | ForEach-Object { $_.Trim() -replace '\\', '/' -replace '^(\./)+', '' } | Where-Object { $_ })
$touched = @(foreach ($feature in $json | Out-String | ConvertFrom-Json) {
    foreach ($source in $feature.source) {
      $regex = ConvertTo-PathRegex $source
      if ($changed -cmatch $regex) { $feature; break }
    }
  })

ConvertTo-Json -InputObject $touched -Depth 3
exit 0
