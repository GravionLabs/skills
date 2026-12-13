<#
.SYNOPSIS
  Lists and validates the scenarios of capability specs and prints JSON: `specs` (`file`, `capability`, `scenarios`) and
  `errors` (`file`, `line`, `message`), with -Base also `removed`. Format: references/spec-scenarios.md.
.DESCRIPTION
  Run from the project root. Exit 1 with the JSON still printed when a spec has a format error, else 0.
  A spec without `## Requirements` (a service spec) has no scenarios and no error.
  Without -Path and without the `governance` key of `.agents/config.json` the output is `{ "governance": false }`.
.PARAMETER Path
  Spec files or folders (every `*.md` below a folder); default: the folder `governance.specDir` (docs/specs).
.PARAMETER Base
  Ref to compare with: every scenario gets `change` (added, changed, unchanged) against the same file at this ref,
  and `removed` lists the scenarios (`file`, `requirement`, `name`) that exist only there.
.PARAMETER Head
  Ref to read the specs from (default: the working tree).
#>
[CmdletBinding(PositionalBinding = $false)]
param(
  [string[]]$Path,
  [string]$Base,
  [string]$Head,
  # `pwsh <script> -Path a b` binds only `a` to -Path
  [Parameter(ValueFromRemainingArguments)][string[]]$MorePath
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$top = (& git rev-parse --show-toplevel 2>$null)
if ($LASTEXITCODE -ne 0 -or -not $top) { $top = (Get-Location).ProviderPath; $prefix = '' }
else { $prefix = [string](& git rev-parse --show-prefix) }

# Path relative to the repository root, with `/` separators ('.' is the root)
function ConvertTo-RepoPath([string]$Value) {
  $full = if ([System.IO.Path]::IsPathRooted($Value)) { $Value } else { Join-Path $top "$prefix$Value" }
  [System.IO.Path]::GetRelativePath($top, [System.IO.Path]::GetFullPath($full)).Replace('\', '/')
}
# Markdown files at or below a repository path, at a ref or ('') in the working tree
function Get-SpecFile([string]$Ref, [string]$RepoPath) {
  if ($Ref) {
    $files = @(& git -C $top -c core.quotepath=false ls-tree -r --name-only $Ref -- $RepoPath)
    if ($LASTEXITCODE -ne 0) { throw "git ls-tree $Ref -- $RepoPath failed" }
    return $files | Where-Object { $_ -eq $RepoPath -or $_ -like '*.md' }
  }
  $full = Join-Path $top $RepoPath
  if (Test-Path -LiteralPath $full -PathType Leaf) { return $RepoPath }
  if (Test-Path -LiteralPath $full -PathType Container) {
    Get-ChildItem -LiteralPath $full -Recurse -File -Force | Where-Object { $_.Name -like '*.md' } |
      ForEach-Object { [System.IO.Path]::GetRelativePath($top, $_.FullName).Replace('\', '/') }
  }
}
function Read-SpecLine([string]$Ref, [string]$File) {
  if (-not $Ref) { return [System.IO.File]::ReadAllLines((Join-Path $top $File)) }
  $lines = @(& git -C $top show "${Ref}:$File")
  if ($LASTEXITCODE -ne 0) { throw "git show ${Ref}:$File failed" }
  $lines
}

function ConvertFrom-Spec([string]$File, [string[]]$Lines) {
  $scenarios = [System.Collections.Generic.List[object]]::new()
  $errors = [System.Collections.Generic.List[object]]::new()
  $requirements = [System.Collections.Generic.List[object]]::new()
  $title = $null; $requirement = $null; $scenario = $null; $last = $null; $fence = $null; $hasSection = $false; $inSection = $false
  $number = 0
  foreach ($line in $Lines) {
    $number++
    if ($fence) { if ($line.TrimStart().StartsWith($fence)) { $fence = $null }; continue }
    if ($line -match '^\s*(`{3,}|~{3,})') { $fence = $Matches[1]; $last = $null; continue }
    if ($line -cmatch '^(#{1,6})\s+(.*?)\s*$') {
      $level = $Matches[1].Length; $text = $Matches[2]; $last = $null; $scenario = $null
      if ($level -le 3) { $requirement = $null }
      if ($level -eq 1 -and $null -eq $title) { $title = $text }
      if ($level -le 2) { $inSection = $level -eq 2 -and $text -ceq 'Requirements' }
      if ($inSection) { $hasSection = $true }
      if ($level -eq 3 -and $inSection -and $text -cmatch '^Requirement:\s*(.*)$') {
        $requirement = @{ name = $Matches[1]; line = $number; count = 0 }
        $requirements.Add($requirement)
      }
      if ($level -eq 4 -and $text -cmatch '^Scenario:\s*(.*)$') {
        $scenario = @{ name = $Matches[1]; line = $number; requirement = $null; whens = 0; thens = 0
          given = [System.Collections.Generic.List[string]]::new(); when = [System.Collections.Generic.List[string]]::new()
          then = [System.Collections.Generic.List[string]]::new()
        }
        if ($requirement) { $scenario.requirement = $requirement.name; $requirement.count++ }
        $scenarios.Add($scenario)
      }
      continue
    }
    if (-not $scenario) { continue }
    if ($line -cmatch '^\s{0,3}[-*+]\s+(GIVEN|WHEN|THEN|AND)\b\s*(.*?)\s*$') {
      $keyword = $Matches[1]; $value = $Matches[2]
      $last = switch -CaseSensitive ($keyword) {
        'GIVEN' { , $scenario.given }
        'WHEN' { $scenario.whens++; if ($scenario.whens -gt 1) { $errors.Add([ordered]@{ file = $File; line = $number; message = "scenario '$($scenario.name)' has more than one WHEN" }) }; , $scenario.when }
        'THEN' { $scenario.thens++; , $scenario.then }
        'AND' { , $scenario.then }
      }
      $last.Add($value)
    } elseif ($null -ne $last -and $line -match '^\s+(?![-*+]\s)(\S.*?)\s*$') {
      $last[$last.Count - 1] += " $($Matches[1])" # wrapped list item
    } else { $last = $null }
  }

  if (-not $hasSection) { return @{ capability = $title; scenarios = @(); errors = @() } }
  $seen = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($s in $scenarios) {
    $problems = @(
      if (-not $s.requirement) { 'is outside a requirement' }
      if (-not $seen.Add($s.name)) { 'has the name of an earlier scenario of this file' }
      if ($s.whens -eq 0) { 'has no WHEN' }
      if ($s.thens -eq 0) { 'has no THEN' }
    )
    foreach ($p in $problems) { $errors.Add([ordered]@{ file = $File; line = $s.line; message = "scenario '$($s.name)' $p" }) }
  }
  foreach ($r in $requirements) {
    if ($r.count -eq 0) { $errors.Add([ordered]@{ file = $File; line = $r.line; message = "requirement '$($r.name)' has no scenario" }) }
  }
  @{
    capability = $title
    scenarios  = @(foreach ($s in $scenarios) {
        [ordered]@{ requirement = $s.requirement; name = $s.name; given = $s.given.ToArray()
          when = $(if ($s.when.Count) { $s.when[0] } else { $null }); then = $s.then.ToArray()
        }
      })
    errors     = @($errors | Sort-Object { $_.line } -Stable)
  }
}

$roots = @(@($Path) + @($MorePath) | Where-Object { $_ })
$explicit = $roots.Count -gt 0
if ($explicit) { $roots = @($roots | ForEach-Object { ConvertTo-RepoPath $_ }) }
else {
  $configPath = Join-Path $top '.agents/config.json'
  $gov = $null
  if (Test-Path -LiteralPath $configPath) {
    $cfg = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json -AsHashtable
    if ($cfg.ContainsKey('governance') -and $cfg['governance'] -is [System.Collections.IDictionary]) { $gov = $cfg['governance'] }
  }
  if (-not $gov) { '{ "governance": false }'; exit 0 }
  $specDir = if ($gov.ContainsKey('specDir') -and $gov['specDir']) { [string]$gov['specDir'] } else { 'docs/specs' }
  $roots = @($specDir.Trim('/'))
}
foreach ($ref in @($Base, $Head) | Where-Object { $_ }) {
  $null = & git -C $top rev-parse --verify --quiet "$ref^{commit}"
  if ($LASTEXITCODE -ne 0) { throw "unknown ref: $ref" }
}

$headFiles = [System.Collections.Generic.SortedSet[string]]::new([System.StringComparer]::Ordinal)
$baseFiles = [System.Collections.Generic.SortedSet[string]]::new([System.StringComparer]::Ordinal)
foreach ($root in $roots) {
  $inHead = @(Get-SpecFile $Head $root)
  $inBase = @(if ($Base) { Get-SpecFile $Base $root })
  # a mistyped -Path must not pass as "no errors"
  if ($explicit -and -not $inHead -and -not $inBase -and -not (Test-Path -LiteralPath (Join-Path $top $root) -PathType Container)) {
    throw "no spec file at: $root"
  }
  foreach ($f in $inHead) { [void]$headFiles.Add($f) }
  foreach ($f in $inBase) { [void]$baseFiles.Add($f) }
}

# requirement, given, when and then as one string: what `changed` compares
function Get-Content4Compare($Scenario) { ConvertTo-Json -Compress -InputObject @($Scenario.requirement, $Scenario.given, $Scenario.when, $Scenario.then) }

$specs = [System.Collections.Generic.List[object]]::new()
$errors = [System.Collections.Generic.List[object]]::new()
$removed = [System.Collections.Generic.List[object]]::new()
$allFiles = [System.Collections.Generic.SortedSet[string]]::new($headFiles, [System.StringComparer]::Ordinal)
$allFiles.UnionWith($baseFiles)
foreach ($file in $allFiles) {
  $spec = if ($headFiles.Contains($file)) { ConvertFrom-Spec $file @(Read-SpecLine $Head $file) }
  if ($Base) {
    $old = @(if ($baseFiles.Contains($file)) { (ConvertFrom-Spec $file @(Read-SpecLine $Base $file)).scenarios })
    $oldByName = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
    foreach ($s in $old) { [void]$oldByName.TryAdd($s.name, $s) }
    $names = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($s in @(if ($spec) { $spec.scenarios })) {
      [void]$names.Add($s.name)
      $s.change = if (-not $oldByName.ContainsKey($s.name)) { 'added' }
      elseif ((Get-Content4Compare $s) -ceq (Get-Content4Compare $oldByName[$s.name])) { 'unchanged' }
      else { 'changed' }
    }
    foreach ($s in $old) {
      if (-not $names.Contains($s.name)) { $removed.Add([ordered]@{ file = $file; requirement = $s.requirement; name = $s.name }) }
    }
  }
  if ($spec) {
    $specs.Add([ordered]@{ file = $file; capability = $spec.capability; scenarios = $spec.scenarios })
    foreach ($e in $spec.errors) { $errors.Add($e) }
  }
}

$result = [ordered]@{ specs = $specs; errors = $errors }
if ($Base) { $result.removed = $removed }
$result | ConvertTo-Json -Depth 6
if ($errors.Count) { exit 1 }
