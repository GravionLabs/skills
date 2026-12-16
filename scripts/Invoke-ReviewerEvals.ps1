#!/usr/bin/env pwsh
#Requires -Version 7.0
<#
.SYNOPSIS
  Measures how many defects deliver-review finds per model tier, and how often it blocks a clean diff.
.DESCRIPTION
  Per case of evals/deliver-review/ and tier it builds a local git repository (base/ committed on main, change.diff
  committed on a branch, checked out detached, with a bare origin), installs the reviewer skills of this checkout
  into it and starts `claude -p` with the review brief of the loop (`reviewBrief` of loop/review-brief.mts, #1804:
  the criteria of the issue, the diff and a checklist) and its structured result (`--json-schema`). The verdict files and the cost of each session are recorded, then
  scripts/reviewer-eval-score.mjs writes the result. The model of a tier comes from resolve-model.mts.
  Never run in CI: every case and tier is a real model session.
  -DryRun / -WhatIf builds the case repositories and starts no session. See site/usage/reviewer-evals.md.
.PARAMETER Cases    Case folder (default evals/deliver-review).
.PARAMETER Case     Case ids to run, as `a,b` (default: all).
.PARAMETER Tier     Tiers to run, as `a,b` (default fast,standard,strong).
.PARAMETER Out      Result JSON (default evals/results/reviewer-results.json).
.PARAMETER Records  Folder of the verdict files (default evals/results/reviewer-runs).
.PARAMETER MaxTurns Turn cap per session (default 40).
.PARAMETER ThrottleLimit Parallel sessions (default 4).
.PARAMETER DryRun   Build and check the case repositories, call nothing (also -WhatIf).
.PARAMETER Keep     Keep the working folders and print their path.
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$Cases = 'evals/deliver-review',
  [string[]]$Case,
  [string[]]$Tier = @('fast', 'standard', 'strong'),
  [string]$Out = 'evals/results/reviewer-results.json',
  [string]$Records = 'evals/results/reviewer-runs',
  [int]$MaxTurns = 40,
  [int]$ThrottleLimit = 4,
  [switch]$DryRun,
  [switch]$Keep
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dry = $DryRun -or $WhatIfPreference
$WhatIfPreference = $false   # a dry run still builds the repositories

# `pwsh <file>` passes `a,b` as one string
$Tier = @($Tier -split ',')
foreach ($t in $Tier) { if ($t -notin 'fast', 'standard', 'strong') { throw "Unknown tier '$t'." } }
$casesDir = (Resolve-Path $Cases).Path
$ids = @(Get-ChildItem $casesDir -Directory | Where-Object { Test-Path (Join-Path $_ 'case.json') } | ForEach-Object Name | Sort-Object)
if ($Case) {
  $Case = @($Case -split ',')
  $unknown = @($Case | Where-Object { $_ -notin $ids })
  if ($unknown) { throw "Unknown case: $($unknown -join ', ')." }
  $ids = $Case
}
if (-not $ids) { throw "No case in $casesDir." }

$loopDir = (Join-Path $root 'skills/delivery/deliver/scripts/loop') -replace '\\', '/'
$briefScript = @"
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { reviewBrief } from '$loopDir/review-brief.mts';
import { issueWorktrees } from '$loopDir/worktree.mts';
const [issue, issueFile, repo] = process.argv.slice(1);
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const changes = await issueWorktrees(repo).changes(repo, 'main', head);
console.log(reviewBrief({ issue: Number(issue), base: 'main', head, issueText: readFileSync(issueFile, 'utf8'), issueFile, changes }));
"@
$models = [ordered]@{}
foreach ($t in $Tier) {
  $models[$t] = node (Join-Path $root 'skills/delivery/deliver/scripts/resolve-model.mts') review --tier $t
  if ($LASTEXITCODE -ne 0) { throw "Cannot resolve the model of tier '$t'." }
}

# The reviewer skills of this checkout with everything they require; ts-* are the language skills of the cases.
$skillDirs = @{}
Get-ChildItem (Join-Path $root 'skills/*/*') -Directory | ForEach-Object { $skillDirs[$_.Name] = $_.FullName }
$skills = [Collections.Generic.List[string]]@('deliver-review', 'code-review', 'detect-techstack', 'ts-implementation', 'ts-test')
for ($i = 0; $i -lt $skills.Count; $i++) {
  $text = Get-Content (Join-Path $skillDirs[$skills[$i]] 'SKILL.md') -Raw
  if ($text -match '(?m)^\s+requires:\s*(.+?)\s*$') {
    foreach ($name in $Matches[1] -split '[,\s]+') { if ($name -and $name -notin $skills) { $skills.Add($name) } }
  }
}

function Invoke-Git {
  git -c user.name=dev -c user.email=dev@example.com -c commit.gpgsign=false -c core.autocrlf=false -c core.hooksPath=/dev/null @args
  if ($LASTEXITCODE -ne 0) { throw "git failed: $args" }
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) "run-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory $tmp | Out-Null
try {
  $work = @()
  foreach ($t in $Tier) {
    foreach ($id in $ids) {
      $source = Join-Path $casesDir $id
      $meta = Get-Content (Join-Path $source 'case.json') -Raw | ConvertFrom-Json
      $dir = Join-Path $tmp "w$($work.Count + 1)"
      $repo = Join-Path $dir 'repo'
      $origin = Join-Path $dir 'origin.git'
      New-Item -ItemType Directory $repo | Out-Null
      Copy-Item (Join-Path $source 'base/*') $repo -Recurse -Force
      $issue = Join-Path $dir "$($meta.issue).issue.md"
      Copy-Item (Join-Path $source 'issue.md') $issue
      $title = (Get-Content $issue -TotalCount 1) -replace '^#\s*(\[\w+\]\s*)?', ''
      Invoke-Git init -q --bare -b main $origin
      Invoke-Git -C $repo init -q -b main
      Invoke-Git -C $repo add -A
      Invoke-Git -C $repo commit -q -m 'chore: initial state'
      Invoke-Git -C $repo remote add origin $origin
      Invoke-Git -C $repo push -q origin main
      Invoke-Git -C $repo checkout -q -b "feat/$($meta.issue)-change"
      Invoke-Git -C $repo apply --index --whitespace=nowarn (Join-Path $source 'change.diff')
      Invoke-Git -C $repo commit -q -m $title
      Invoke-Git -C $repo push -q origin HEAD
      Invoke-Git -C $repo checkout -q --detach

      # what the reviewer sees holds neither the description of the defect nor the word for it
      $hidden = @('seeded') + @($meta.defect.summary | Where-Object { $_ })
      $seen = @(Get-ChildItem $repo -Recurse -File -Force | Where-Object { $_.FullName -notmatch '[\\/]\.git[\\/]' }) + @(Get-Item $issue)
      $log = (Invoke-Git -C $repo log --format=%B) -join "`n"
      foreach ($word in $hidden) {
        $hit = @($seen | Where-Object { $_.FullName.Substring($tmp.Length) -like "*$word*" -or (Get-Content $_ -Raw) -like "*$word*" })
        if ($hit -or $log -like "*$word*") { throw "Case $id shows '$word' to the reviewer; nothing was started." }
      }

      foreach ($name in $skills) {
        $target = Join-Path $repo ".claude/skills/$name"
        New-Item -ItemType Directory $target -Force | Out-Null
        Copy-Item (Join-Path $skillDirs[$name] '*') $target -Recurse -Force
      }
      Add-Content (Join-Path $repo '.git/info/exclude') '.claude/'
      # the brief the loop gives a first review: criteria, diff and checklist (#1804)
      $brief = (node --input-type=module -e $briefScript $meta.issue $issue $repo) -join "`n"
      if ($LASTEXITCODE -ne 0) { throw "Cannot build the review brief of case $id." }
      $work += [pscustomobject]@{ case = $id; tier = $t; model = $models[$t]; issue = $meta.issue; dir = $dir; repo = $repo; issueFile = $issue; prompt = $brief }
    }
  }

  $schema = Get-Content (Join-Path $root 'skills/delivery/deliver/schema/review-verdict.schema.json') -Raw | ConvertFrom-Json -AsHashtable
  # Claude Code refuses `$schema` and top-level combinators (loop/harness/claude.mts)
  foreach ($key in '$schema', 'oneOf', 'anyOf', 'allOf') { $schema.Remove($key) }
  $schemaText = $schema | ConvertTo-Json -Depth 20 -Compress
  $flags = @('--json-schema', $schemaText, '--permission-mode', 'auto', '--setting-sources', 'project', '--output-format', 'json', '--max-turns', $MaxTurns, '--disallowedTools', 'ScheduleWakeup', 'CronCreate')
  if ($dry) {
    foreach ($w in $work) {
      $changed = @(Invoke-Git -C $w.repo diff --name-only origin/main...HEAD)
      Write-Host "Built $($w.tier)/$($w.case): $($changed -join ', ')"
    }
    Write-Host "Brief: $($work[0].prompt.Length) characters, starts with: $($work[0].prompt.Substring(0, 120))"
    Write-Host "Session: claude -p '<brief>' --model <model> --add-dir <folder> $($flags -join ' ')"
    foreach ($t in $Tier) { Write-Host "Tier $($t): $($models[$t]), $($ids.Count) sessions" }
    Write-Host "Skills: $($skills -join ', ')"
    return
  }

  $recordsDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Records)
  foreach ($t in $Tier) {
    $folder = Join-Path $recordsDir $t
    New-Item -ItemType Directory $folder -Force | Out-Null
    # a failed session must not be scored with the verdict of an earlier run
    foreach ($id in $ids) { Remove-Item (Join-Path $folder "$id.json"), (Join-Path $folder "$id.session.json") -ErrorAction SilentlyContinue }
  }
  [ordered]@{ date = (Get-Date -Format 'yyyy-MM-dd'); tiers = $models; cases = @($ids) } | ConvertTo-Json | Set-Content (Join-Path $recordsDir 'run.json')

  $work | ForEach-Object -ThrottleLimit $ThrottleLimit -Parallel {
    $w = $_
    Get-ChildItem env: | Where-Object Name -Like 'DELIVER_*' | ForEach-Object { Remove-Item "env:$($_.Name)" -ErrorAction SilentlyContinue }
    $start = [Diagnostics.ProcessStartInfo]::new((Get-Command claude -CommandType Application | Select-Object -First 1).Source)
    foreach ($a in @('-p', $w.prompt, '--model', $w.model, '--add-dir', $w.dir) + $using:flags) { $start.ArgumentList.Add([string]$a) }
    $start.WorkingDirectory = $w.repo
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $process = [Diagnostics.Process]::Start($start)
    $process.StandardInput.Close()
    $reply = $process.StandardOutput.ReadToEnd()
    $process.WaitForExit()
    $cost = $null
    $verdict = $null
    try {
      $session = $reply | ConvertFrom-Json -AsHashtable
      $cost = $session.total_cost_usd
      $verdict = $session.structured_output
    }
    catch { Write-Warning "$($w.tier)/$($w.case): no session result" }
    $record = Join-Path (Join-Path $using:recordsDir $w.tier) $w.case
    [ordered]@{ model = $w.model; costUsd = $cost } | ConvertTo-Json | Set-Content "$record.session.json"
    if ($null -ne $verdict) { $verdict | ConvertTo-Json -Depth 20 | Set-Content "$record.json" }
  }

  node (Join-Path $root 'scripts/reviewer-eval-score.mjs') score $casesDir $recordsDir $Out
  if ($LASTEXITCODE -ne 0) { throw 'Scoring failed.' }
  Write-Host "Result: $Out"
}
finally {
  if ($Keep) { Write-Host "Working folders: $tmp" } else { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
