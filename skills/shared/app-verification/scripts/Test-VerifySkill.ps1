<#
.SYNOPSIS
  Checks the structure of a generated verify-<app> skill.
.DESCRIPTION
  SKILL.md needs a frontmatter with `name` (the folder name) and `description` and the sections Launch, Doctor,
  Drive, Evidence and Cleanup. features/README.md links every feature file of features/ and no missing one.
  Every feature file needs the sections Source, Sub-features, How to get to it, Driving it and Gotchas.
  Headings and links inside fenced code blocks and HTML comments do not count.
  Prints one line per gap. Exit 0 no gap, 1 otherwise.
.PARAMETER Path
  Folder of the generated skill.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$gaps = [System.Collections.Generic.List[string]]::new()

function Get-Prose([string]$file) {
  $text = [string](Get-Content -LiteralPath $file -Raw)
  $text = $text -replace '(?ms)^[ \t]*(```|~~~).*?^[ \t]*\1[ \t]*\r?$', ''
  $text -replace '(?s)<!--.*?-->', ''
}

function Test-Section([string]$text, [string]$label, [string[]]$names) {
  foreach ($name in $names) {
    if ($text -notmatch "(?m)^##[ \t]+$([regex]::Escape($name))[ \t]*\r?$") {
      $gaps.Add("${label}: missing section '## $name'")
    }
  }
}

if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
  "gap: $Path is not a directory"
  exit 1
}
$dir = (Resolve-Path -LiteralPath $Path).ProviderPath

$skill = Join-Path $dir 'SKILL.md'
if (Test-Path -LiteralPath $skill -PathType Leaf) {
  $front = [regex]::Match([string](Get-Content -LiteralPath $skill -Raw), '(?s)\A---\r?\n(.*?)\r?\n---[ \t]*(\r?\n|\z)')
  if (-not $front.Success) {
    $gaps.Add('SKILL.md: missing frontmatter')
  } else {
    $yaml = $front.Groups[1].Value
    $folder = Split-Path $dir -Leaf
    $name = [regex]::Match($yaml, '(?m)^name:[ \t]*(.*?)[ \t]*\r?$').Groups[1].Value.Trim('"', "'")
    if ($name -cne $folder) { $gaps.Add("SKILL.md: frontmatter 'name' must be '$folder'") }
    if ($yaml -notmatch '(?m)^description:[ \t]*\S') { $gaps.Add("SKILL.md: frontmatter lacks 'description'") }
  }
  Test-Section (Get-Prose $skill) 'SKILL.md' 'Launch', 'Doctor', 'Drive', 'Evidence', 'Cleanup'
} else {
  $gaps.Add('SKILL.md: missing file')
}

$features = Join-Path $dir 'features'
$index = Join-Path $features 'README.md'
$files = @(if (Test-Path -LiteralPath $features -PathType Container) {
    Get-ChildItem -LiteralPath $features -Filter '*.md' -File | Where-Object Name -CNE 'README.md' | Sort-Object Name
  })
if (Test-Path -LiteralPath $index -PathType Leaf) {
  $listed = @(foreach ($m in [regex]::Matches((Get-Prose $index), '\]\(<?([^)\s#>]+\.md)(?=[)\s#>])')) {
      $target = $m.Groups[1].Value
      if ($target -notmatch '^[a-z][a-z0-9+.-]*:') { $target -replace '^\./', '' }
    })
  foreach ($target in $listed | Select-Object -Unique) {
    if (-not (Test-Path -LiteralPath (Join-Path $features $target) -PathType Leaf)) {
      $gaps.Add("features/README.md: lists '$target', which does not exist")
    }
  }
  foreach ($file in $files) {
    if ($listed -cnotcontains $file.Name) { $gaps.Add("features/README.md: misses '$($file.Name)'") }
  }
} else {
  $gaps.Add('features/README.md: missing file')
}
foreach ($file in $files) {
  Test-Section (Get-Prose $file.FullName) "features/$($file.Name)" 'Source', 'Sub-features', 'How to get to it', 'Driving it', 'Gotchas'
}

if ($gaps.Count) {
  $gaps | ForEach-Object { "gap: $_" }
  exit 1
}
"ok: $dir ($($files.Count) feature files)"
exit 0
