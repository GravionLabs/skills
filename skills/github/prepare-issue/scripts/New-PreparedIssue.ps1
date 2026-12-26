#!/usr/bin/env pwsh
#Requires -Version 7.0
<#
.SYNOPSIS
  Checks a prepared issue against the template of its kind and creates it with its level and kind label.
.DESCRIPTION
  -DryRun checks only and calls no gh. Without it: creates missing labels, refuses an open issue with the
  same title, creates the issue. Never adds `ready` or an accept label.
  stdout: JSON {kind, title, labels, url}. Exit 0 ok, 2 the issue is incomplete or refused, 1 gh failed.
  Paths of `Touches:` (kind docs) are looked up below the current directory.
.EXAMPLE
  pwsh scripts/New-PreparedIssue.ps1 -Kind research -Title '[PBI] research: queues' -BodyFile body.md -DryRun
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('docs', 'bug', 'risky', 'research', 'review')][string]$Kind,
  [Parameter(Mandatory)][string]$Title,
  [Parameter(Mandatory)][string]$BodyFile,
  [string]$Repo,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'

function Stop-With([int]$Code, [string]$Message) {
  Write-Error $Message -ErrorAction Continue
  exit $Code
}

# Text of each `## ` section, by heading.
function Get-Section([string]$Text) {
  $sections = @{}
  $name = $null
  foreach ($line in $Text -split '\r?\n') {
    if ($line -match '^##\s+(.+?)\s*$') { $name = $Matches[1]; $sections[$name] = '' }
    elseif ($name) { $sections[$name] += "$line`n" }
  }
  $sections
}

if (-not (Test-Path -LiteralPath $BodyFile -PathType Leaf)) { Stop-With 2 "body file not found: $BodyFile" }
$bodyPath = (Resolve-Path -LiteralPath $BodyFile).ProviderPath
$body = "$(Get-Content -Raw -LiteralPath $bodyPath)"
$template = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot "../templates/$Kind.md")
$report = $Kind -in 'research', 'review'
$problems = [Collections.Generic.List[string]]::new()

if ($Title -cnotmatch '^\[(PBI|Bug)\] \S') { $problems.Add('title has to start with "[PBI] " or "[Bug] "') }
$level = if ($Title -cmatch '^\[Bug\] ') { 'bug' } else { 'pbi' }
if ($Kind -eq 'bug' -and $level -ne 'bug') { $problems.Add('kind bug needs a "[Bug] " title') }
if ($report -and $level -ne 'pbi') { $problems.Add("kind $Kind needs a `"[PBI] `" title") }

$required = @([regex]::Matches($template, '(?m)^##\s+(.+?)\s*$') | ForEach-Object { $_.Groups[1].Value })
if ($level -eq 'bug' -and -not $report -and $required -notcontains 'Reproduction') { $required += 'Reproduction' }
$sections = Get-Section $body
foreach ($heading in $required) {
  if (-not "$($sections[$heading])".Trim()) { $problems.Add("section `"## $heading`" is missing or empty") }
}
foreach ($placeholder in [regex]::Matches($template, '<[a-zA-Z][^<>\n]*>') | ForEach-Object Value | Sort-Object -Unique) {
  if ($body.Contains($placeholder)) { $problems.Add("placeholder left in the body: $placeholder") }
}

$lines = if ($Kind -eq 'review') {
  @{ 'Repository: <owner/repo>' = '(?m)^Repository: [\w.-]+/[\w.-]+\s*$'; 'Commit: <commit id>' = '(?m)^Commit: [0-9a-f]{7,40}\s*$' }
} elseif (-not $report) {
  @{
    'Tests: <seam>' = '(?m)^Tests: \S'; 'Touches: <paths>' = '(?m)^Touches: \S'; 'Size: S or M' = '(?m)^Size: [SM]\b'
    'Tier: <tier>' = '(?m)^Tier: \S'; 'Level: low|medium|high.' = '(?m)^Level: (low|medium|high)\.'
  }
} else { @{} }
if ($report) { $lines['Cost limit: <amount> USD'] = '(?m)^Cost limit: (?=[\d.]*[1-9])\d+(\.\d+)? USD\s*$' }
foreach ($line in $lines.GetEnumerator()) {
  if ($body -cnotmatch $line.Value) { $problems.Add("line `"$($line.Key)`" is missing or malformed") }
}

# Plain documentation only: files that steer agents or record decisions never take flow:docs.
if ($Kind -eq 'docs' -and $body -match '(?m)^Touches: (.+)$') {
  $steering = '(^|/)(AGENTS|CLAUDE|SKILL)\.md$|(^|/)(\.agents|\.claude|\.github|prompts)(/|$)|(^|/)docs/adr(/|$)'
  foreach ($entry in $Matches[1] -split ',') {
    $path = $entry.Trim().Trim('`').Replace('\', '/') -replace '^\./', ''
    if (-not $path) { continue }
    $files = @($path)
    if (Test-Path -LiteralPath $path -PathType Container) {
      $files += Get-ChildItem -LiteralPath $path -Recurse -File -Force |
        ForEach-Object { (Resolve-Path -LiteralPath $_.FullName -Relative).Replace('\', '/') -replace '^\./', '' }
    }
    if ($files -match $steering) { $problems.Add("no flow:docs for $path`: it holds files that steer agents or record decisions") }
  }
}

if ($problems.Count) { Stop-With 2 ($problems -join "`n") }

$labels = @($level, "flow:$Kind")
$result = [ordered]@{ kind = $Kind; title = $Title; labels = $labels; url = $null }
if ($DryRun) { $result | ConvertTo-Json -Compress; return }

$repoArgs = if ($Repo) { @('--repo', $Repo) } else { @() }

$open = gh issue list @repoArgs --state open --limit 1000 --json title,url
if ($LASTEXITCODE -ne 0) { Stop-With 1 'gh issue list failed' }
$same = @($open | ConvertFrom-Json) | Where-Object { $_.title -eq $Title } | Select-Object -First 1
if ($same) { Stop-With 2 "an open issue with this title exists: $($same.url)" }

$existing = @(gh label list @repoArgs --limit 1000 --json name --jq '.[].name')
if ($LASTEXITCODE -ne 0) { Stop-With 1 'gh label list failed' }
$known = @{
  pbi  = @('5319E7', 'Product backlog item')
  bug  = @('D73A4A', 'Something is not working')
  flow = @('1D76DB', 'Kind of work: chooses the flow')
}
foreach ($label in $labels) {
  if ($existing -contains $label) { continue }
  $color, $description = $known[($label -split ':')[0]]
  gh label create $label @repoArgs --color $color --description $description | Out-Null
  if ($LASTEXITCODE -ne 0) { Stop-With 1 "gh label create $label failed" }
}

$url = gh issue create @repoArgs --title $Title --body-file $bodyPath --label $labels[0] --label $labels[1]
if ($LASTEXITCODE -ne 0) { Stop-With 1 'gh issue create failed' }
$result.url = "$(@($url)[-1])".Trim()
$result | ConvertTo-Json -Compress
