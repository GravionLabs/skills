<#
.SYNOPSIS
  Prints the features of a verify-<app> skill as JSON.
.DESCRIPTION
  One object per feature file of features/ (README.md is the index, not a feature), sorted by file name:
  `name` (the `# ` heading, else the file name), `file` (relative to the skill folder) and `source` (the paths
  and globs of the `## Source` list; the backticked spans a list item starts with, else the whole item).
  Text inside fenced code blocks and HTML comments does not count. A skill without feature files prints [].
  Exit 0, or 1 with one line when the folder or its features/ folder is missing.
.PARAMETER Path
  Folder of the verify-<app> skill.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
  "error: $Path is not a directory"
  exit 1
}
$features = Join-Path (Resolve-Path -LiteralPath $Path).ProviderPath 'features'
if (-not (Test-Path -LiteralPath $features -PathType Container)) {
  "error: $Path has no features/ folder"
  exit 1
}

$map = @(foreach ($file in Get-ChildItem -LiteralPath $features -Filter '*.md' -File | Where-Object Name -CNE 'README.md' | Sort-Object Name) {
    $text = [string](Get-Content -LiteralPath $file.FullName -Raw)
    $text = $text -replace '(?ms)^[ \t]*(```|~~~).*?^[ \t]*\1[ \t]*\r?$', ''
    $text = $text -replace '(?s)<!--.*?-->', ''
    $heading = [regex]::Match($text, '(?m)^#[ \t]+(.*?)[ \t]*\r?$')
    $section = [regex]::Match($text, '(?ms)^##[ \t]+Source[ \t]*\r?$(.*?)(?=^##[ \t]|\z)').Groups[1].Value
    $source = @(foreach ($item in [regex]::Matches($section, '(?m)^[ \t]*[-*][ \t]+(.*?)[ \t]*\r?$')) {
        $value = $item.Groups[1].Value
        $spans = [regex]::Match($value, '^`[^`]+`(?:(?:[ \t]*,[ \t]*|[ \t]+)`[^`]+`)*').Value
        if ($spans) { [regex]::Matches($spans, '`([^`]+)`') | ForEach-Object { $_.Groups[1].Value } }
        elseif ($value) { $value }
      })
    [ordered]@{
      name   = if ($heading.Success) { $heading.Groups[1].Value } else { $file.BaseName }
      file   = "features/$($file.Name)"
      source = $source
    }
  })

ConvertTo-Json -InputObject $map -Depth 3
exit 0
