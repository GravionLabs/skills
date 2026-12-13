#!/usr/bin/env pwsh
#Requires -Version 7.0
<#
.SYNOPSIS
  Runs a blinded A/B behavior eval: the same organic task against two versions of a skill, scored by one judge.
.DESCRIPTION
  Reads a scenario of evals/behavior/ (prompt, skeleton, rubric, two variants as git refs of one skill folder;
  the ref `none` is the variant without the skill).
  Per variant and run it builds a sanitized working directory (skeleton + the skill of the ref; for `none` the
  skill folder is absent; `disable-model-invocation` is removed so the organic prompt can load the skill), checks that
  no blinding word (eval, test, judge, rubric, candidate, benchmark) is in a name, file or the prompt, and starts
  `claude -p`. The skill files a run read come from its transcript. One judge session scores all outputs under
  neutral labels in shuffled order. Never run in CI: every run and the judge are real model sessions.
  -DryRun / -WhatIf runs the blinding check and lists the commands without calling claude.
  See site/usage/behavior-evals.md.
.PARAMETER Scenario   Scenario folder or scenario.json (default evals/behavior/code-review-duplicated-code).
.PARAMETER Runs       Candidate runs per variant (default 3).
.PARAMETER Out        Result JSON (default evals/results/behavior-results.json).
.PARAMETER Ref        Two git refs (or `none`) that replace the refs of the scenario (variant 1, variant 2), as `a,b`.
.PARAMETER Model      Candidate model (default sonnet).
.PARAMETER JudgeModel Judge model (default opus, not the candidate model).
.PARAMETER MaxTurns   Turn cap per candidate (default 12).
.PARAMETER ThrottleLimit Parallel candidate sessions (default 4).
.PARAMETER DryRun     Check blinding, list the commands, call nothing (also -WhatIf).
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$Scenario = 'evals/behavior/code-review-duplicated-code',
  [int]$Runs = 3,
  [string]$Out = 'evals/results/behavior-results.json',
  [string[]]$Ref,
  [string]$Model = 'sonnet',
  [string]$JudgeModel = 'opus',
  [int]$MaxTurns = 12,
  [int]$ThrottleLimit = 4,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$scorer = Join-Path $root 'scripts/behavior-eval-score.mjs'
$file = if (Test-Path $Scenario -PathType Container) { Join-Path $Scenario 'scenario.json' } else { $Scenario }
$sc = Get-Content $file -Raw | ConvertFrom-Json
if ($Ref) {
  $Ref = @($Ref -split ',')   # `pwsh <file>` passes `a,b` as one string
  if ($Ref.Count -ne 2) { throw '-Ref needs exactly two git refs.' }
  $sc.variants[0].ref = $Ref[0]; $sc.variants[1].ref = $Ref[1]
}
$skeleton = Join-Path (Split-Path $file -Parent) $sc.skeleton
$skillName = Split-Path $sc.skill -Leaf
$tools = @('--tools', 'Skill,Read,Glob,Grep', '--disallowedTools', 'Edit', 'Write', 'MultiEdit', 'Bash', 'NotebookEdit', 'Task', 'WebFetch', 'WebSearch')
# project settings only: a skill installed for the user must not stand in for the variant
$candArgs = @('--output-format', 'stream-json', '--verbose', '--model', $Model, '--max-turns', $MaxTurns, '--setting-sources', 'project') + $tools
$judgeArgs = @('--output-format', 'text', '--model', $JudgeModel, '--max-turns', 1, '--tools', '')

$tmp = Join-Path ([IO.Path]::GetTempPath()) "run-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory $tmp | Out-Null
try {
  # one sanitized working directory per variant and run: neutral name, skeleton, skill of the ref
  $work = @()
  foreach ($v in $sc.variants) {
    foreach ($n in 1..$Runs) {
      $dir = Join-Path $tmp "w$($work.Count + 1)"
      New-Item -ItemType Directory $dir | Out-Null
      Copy-Item (Join-Path $skeleton '*') $dir -Recurse -Force
      $skillDir = Join-Path $dir ".claude/skills/$skillName"
      if ($v.ref -ne 'none') {
        New-Item -ItemType Directory $skillDir -Force | Out-Null
        $tar = Join-Path $tmp "skill-$($work.Count + 1).tar"
        git -C $root archive --format=tar -o $tar "$($v.ref):$($sc.skill)"
        if ($LASTEXITCODE -ne 0) { throw "Cannot export $($sc.skill) at '$($v.ref)'." }
        tar -xf $tar -C $skillDir
        Remove-Item $tar
        # a skill only a person may invoke would never load from the prompt: both variants would be alike
        $md = Join-Path $skillDir 'SKILL.md'
        $text = Get-Content $md -Raw
        Set-Content $md ($text -replace '\A(---\r?\n(?:(?!---).*\n)*?)disable-model-invocation:.*\n', '$1') -NoNewline
      }
      $work += [pscustomobject]@{ variant = $v.name; run = $n; dir = $dir; n = $work.Count + 1 }
    }
  }
  $promptFile = Join-Path $tmp 'prompt.txt'
  Set-Content $promptFile $sc.prompt -NoNewline
  foreach ($w in $work) {
    node $scorer blinding $w.dir $promptFile ".claude/skills/$skillName"   # skill text only counts by file name
    if ($LASTEXITCODE -ne 0) { throw "Blinding check failed for $($w.dir); nothing was started." }
  }
  if ($tmp -match '(?i)(^|[^a-z0-9])(eval|evals|test|tests|judge|rubric|candidate|benchmark)([^a-z0-9]|$)') {
    throw "The temp path $tmp holds a blinding word; set TMPDIR to a neutral folder."
  }
  if ($DryRun -or $WhatIfPreference) {
    Write-Host "Blinding check passed for $($work.Count) working directories."
    Write-Host "Judge: claude -p <prompt> $($judgeArgs -join ' ')  (1 session, $($work.Count) outputs)"
    foreach ($v in $sc.variants) {
      $dirs = @($work | Where-Object variant -EQ $v.name)
      $present = Test-Path (Join-Path $dirs[0].dir ".claude/skills/$skillName/SKILL.md")
      $what = if ($v.ref -eq 'none') { "without $($sc.skill)" } else { "$($sc.skill) at $($v.ref)" }
      Write-Host "Variant $($v.name): $what, $Runs runs, skill folder $(if ($present) { 'present' } else { 'absent' })"
      Write-Host "  Candidate: claude -p <prompt> $($candArgs -join ' ')  (cwd = working directory, $($dirs.Count) sessions)"
    }
    return
  }
  $records = $work | ForEach-Object -ThrottleLimit $ThrottleLimit -Parallel {
    $w = $_
    $t = Join-Path $using:tmp "transcript-$($w.n).jsonl"
    $analysis = $null
    foreach ($attempt in 1..2) {   # a failed session is retried once
      Push-Location $w.dir
      try { $null | & claude -p $using:sc.prompt @using:candArgs > $t 2>$null } finally { Pop-Location }
      $json = node $using:scorer extract $t $w.dir
      $analysis = if ($LASTEXITCODE -eq 0 -and $json) { $json | ConvertFrom-Json } else { [pscustomobject]@{ output = ''; skillFilesRead = @(); invoked = @(); failed = $true } }
      if (-not $analysis.failed) { break }
    }
    [pscustomobject]@{ variant = $w.variant; run = $w.run; output = $analysis.output; skillFilesRead = @($analysis.skillFilesRead); invoked = @($analysis.invoked); failed = [bool]$analysis.failed }
  }
  $meta = [ordered]@{ date = (Get-Date -Format 'yyyy-MM-dd'); model = $Model; judgeModel = $JudgeModel; runs = $Runs; maxTurns = $MaxTurns }
  $inputFile = Join-Path $tmp 'input.json'
  ConvertTo-Json -InputObject ([ordered]@{ scenario = $sc; meta = $meta; runs = @($records) }) -Depth 8 | Set-Content $inputFile
  $judgePrompt = Join-Path $tmp 'judge-prompt.txt'; $keyFile = Join-Path $tmp 'key.json'
  node $scorer judge-prompt $inputFile $judgePrompt $keyFile (Get-Random -Maximum 1000000)
  if ($LASTEXITCODE -ne 0) { throw 'Cannot build the judge prompt (no successful run?).' }
  New-Item -ItemType Directory (Split-Path ([IO.Path]::GetFullPath($Out)) -Parent) -Force | Out-Null
  $reply = Join-Path $tmp 'judge-reply.txt'
  foreach ($attempt in 1..2) {   # one retry when the reply is not a valid score table
    Get-Content $judgePrompt -Raw | & claude -p @judgeArgs > $reply 2>$null
    node $scorer score $inputFile $keyFile $reply $Out
    if ($LASTEXITCODE -eq 0) { break }
  }
  if ($LASTEXITCODE -ne 0) { throw 'The judge reply was not usable twice.' }
  Write-Host "Result: $Out"
}
finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
