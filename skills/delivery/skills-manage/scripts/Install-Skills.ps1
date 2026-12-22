<#
.SYNOPSIS
  Resolve and install the GravionLabs skill groups a project needs with `npx skills`.

.DESCRIPTION
  A group is a plugin of .claude-plugin/marketplace.json in GravionLabs/skills; groups.json next to this
  script is its copy (kept in sync by scripts/check-marketplace.mjs). `core` and `all` are presets, not
  groups: core = shared, github, delivery, statusline; all = every group except skill-tooling.

  The groups vault, school and teacher are external: their skills live in GravionLabs/nixe. Only vault-setup
  is installed from there; `/vault-setup <profile>` (para, school, teacher) installs the skills of the profile.

  Without -Groups (project install) the installed detect-techstack script maps the stack to groups
  (ts/js -> ts, py -> py, cs -> dotnet, rs -> rs, go -> go, kt -> kt,
  swift -> swift, angular -> ng). It is looked up in the
  user's own skill directories first; a copy that only exists in the project is repository code and runs
  only with -TrustProject. The base groups shared, github, delivery are added when their marker skill is
  missing from the user's skill directories. -Global without -Groups proposes only the base groups.

  A notes vault (a .nixe/ or .obsidian/ folder in the current directory and no build file) gets vault, school
  when Profile.md exists or .nixe/config.json has files.school-profile, and teacher when Teacher.md or
  Lehrkraft.md exists or it has files.teacher-profile; a project install without -Groups only.

  Every wanted skill that is already installed in the target scope (a directory of that name in one of the
  agent skill directories) is skipped; vault-setup only when the lock file of the scope records
  GravionLabs/nixe as its source, else it is installed again from there. All remaining GravionLabs/skills skills go into one call:
    npx -y skills add GravionLabs/skills[#<ref>] --skill <a> --skill <b> ... -a <agent> ... -y [-g] [--copy]
  vault, school and teacher get one call for vault-setup from GravionLabs/nixe, not pinned (-Ref does not apply),
  so a vault follows the released Nixe (`npx skills update`).
  External dependencies get their own pinned call: ng -> angular/skills (angular-developer),
  dotnet -> dotnet/skills (the three skills of its dotnet plugin).
  npx output goes to stderr, so stdout is pure JSON.

.PARAMETER Groups
  Comma-separated groups or presets: shared, github, delivery, statusline, ts, py, ng, dotnet, rs, go, kt, swift,
  vault, school, teacher, core, all (vault, school and teacher are not part of either preset). Skips detection.

.PARAMETER Global
  Install user-wide (skills -g) instead of into the project.

.PARAMETER Ref
  Tag, branch or commit sha of GravionLabs/skills (`#<ref>`). Without it the default branch is installed.

.PARAMETER Agents
  Agents to install for (skills -a). Default: claude-code, opencode, github-copilot.

.PARAMETER Copy
  Copy instead of symlinking (skills --copy). On by default on Windows, where symlinks need Developer Mode.

.PARAMETER TrustProject
  Allow running a project-local Detect-TechStack.ps1 (repository code). Off by default.

.PARAMETER Update
  Update the installed skills instead of installing: runs `npx skills check` (-g with -Global), reports its
  output as `check`, and (without -DryRun) `npx skills update`. Afterwards the script starts itself again in a
  new process, so the refreshed groups.json counts, for the groups with an installed member (or -Groups) and
  reports the skills that are new in them as `newMembers` with their `newMemberCommands` (a dry run, nothing
  installed). Install them with the same command without -Update.

.PARAMETER DryRun
  Print the commands in the JSON result, run nothing. The result lists `wouldInstall`, not `installed`.

.OUTPUTS
  JSON {dryRun, groups, installed|wouldInstall, skipped, failed, missingRequirements, commands, dependencies, notes}.
  missingRequirements (also of -Update): [{skill, missing}], per installed skill of the target scope the skills
  of its metadata.requires that are not installed (a project install also counts the home skill directories).
  Reported only, nothing is installed for it.
  Exit 1 when npx or pwsh 7 is missing, a group name is invalid or an install command fails.
#>
param(
  [string[]]$Groups,
  [switch]$Global,
  [string]$Ref,
  [string[]]$Agents = @('claude-code', 'opencode', 'github-copilot'),
  [switch]$Copy,
  [switch]$TrustProject,
  [switch]$DryRun,
  [switch]$Update
)

$ErrorActionPreference = 'Stop'

if ($PSVersionTable.PSVersion.Major -lt 7) {
  [Console]::Error.WriteLine('PowerShell 7+ is required (https://aka.ms/powershell).')
  exit 1
}
if (($Update -or -not $DryRun) -and -not (Get-Command npx -ErrorAction SilentlyContinue)) {
  [Console]::Error.WriteLine('npx not found on PATH. Install Node.js 22+ (https://nodejs.org), which brings npx.')
  exit 1
}

$source = 'GravionLabs/skills'
$groupMap = Get-Content -Raw (Join-Path $PSScriptRoot 'groups.json') | ConvertFrom-Json -AsHashtable
$presets = @{
  core = @('shared', 'github', 'delivery', 'statusline')
  all  = @($groupMap.Keys | Where-Object { $_ -notin @('skill-tooling') } | Sort-Object)
}
$external = @{
  ng     = [ordered]@{ source = 'angular/skills#fb461d70b5227ca49389f9ad5b4f2fe3a4ff6efa'; skills = @('angular-developer') }
  dotnet = [ordered]@{ source = 'dotnet/skills#cb7c10bd32b250459632df9e6fa1350cdaf00b18'; skills = @('csharp-scripts', 'dotnet-pinvoke', 'nuget-trusted-publishing') }
}
# Vault groups -> profile of /vault-setup; their skills come from GravionLabs/nixe, not from groups.json
$vaultSource = 'GravionLabs/nixe'
$vaultProfiles = [ordered]@{ vault = 'para'; school = 'school'; teacher = 'teacher' }
$valid = @($groupMap.Keys | Where-Object { $_ -notin @('skill-tooling') }) + @($vaultProfiles.Keys) + @('core', 'all') | Sort-Object

# #1969: the renamed language ids; the groups of rust and kotlin were renamed too, dotnet stays a group
$renamed = [ordered]@{ rust = 'rs'; dotnet = 'cs'; kotlin = 'kt' }
$guide = 'https://gravionlabs.github.io/skills/guides/migrate-v7'

# pwsh -File passes "ts,ng" as one string: split on commas, then validate
if ($PSBoundParameters.ContainsKey('Groups')) {
  $Groups = @($Groups | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  if ($Groups.Count -eq 0) { [Console]::Error.WriteLine("-Groups is empty. Valid: $($valid -join ', ')"); exit 1 }
  $old = @($Groups | Where-Object { $_ -ne 'dotnet' -and $renamed.Contains($_) } | ForEach-Object { "'$_' is now '$($renamed[$_])'" })
  if ($old) { [Console]::Error.WriteLine("Renamed group(s): $($old -join ', ') (see $guide)"); exit 1 }
  $bad = @($Groups | Where-Object { $valid -notcontains $_ })
  if ($bad) { [Console]::Error.WriteLine("Invalid group(s): $($bad -join ', '). Valid: $($valid -join ', ')"); exit 1 }
}
$Agents = @($Agents | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($Ref -and $Ref -notmatch '^[\w][\w./-]*$') {
  [Console]::Error.WriteLine("Invalid -Ref '$Ref': use a tag, branch or commit sha.")
  exit 1
}

$notes = [System.Collections.Generic.List[string]]::new()
# Windows: %USERPROFILE% (Git Bash's HOME may differ); GRAVIONLABS_TEST_WINDOWS=1 forces it (test seam, undocumented)
$isWin = [bool]$IsWindows -or $env:GRAVIONLABS_TEST_WINDOWS -eq '1'
$userHome = if ($isWin -and $env:USERPROFILE) { $env:USERPROFILE } elseif ($env:HOME) { $env:HOME } else { $env:USERPROFILE }
$projectDirs = '.claude/skills', '.agents/skills', '.opencode/skills', '.github/skills'
$homeDirs = '.claude/skills', '.agents/skills', '.config/opencode/skills', '.copilot/skills'
$scopeBase = if ($Global) { $userHome } else { (Get-Location).Path }
$scopeDirs = if ($Global) { $homeDirs } else { $projectDirs }

function Test-Installed([string]$skill, [string]$base, [string[]]$dirs) {
  foreach ($d in $dirs) { if (Test-Path (Join-Path $base "$d/$skill/SKILL.md")) { return $true } }
  return $false
}

# The source the skills CLI recorded for an installed skill of the target scope; $null without a lock entry
function Get-LockSource([string]$skill) {
  $lock = if (-not $Global) { Join-Path $scopeBase 'skills-lock.json' }
  elseif ($env:XDG_STATE_HOME) { Join-Path $env:XDG_STATE_HOME 'skills/.skill-lock.json' }
  else { Join-Path $userHome '.agents/.skill-lock.json' }
  if (-not (Test-Path -LiteralPath $lock -PathType Leaf)) { return $null }
  try { return (Get-Content -Raw -LiteralPath $lock | ConvertFrom-Json -AsHashtable -ErrorAction Stop).skills.$skill.source }
  catch { $notes.Add("$lock is not valid JSON: the source of $skill is unknown."); return $null }
}

# Per installed skill of the target scope: the skills of its metadata.requires that the host does not
# load there: a project also loads the home skills, a global install only those.
# (planned = what this run installs). The skills CLI knows no requirements, so this only reports.
function Get-MissingRequirement([string[]]$planned) {
  $seen = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($d in $scopeDirs) {
    foreach ($dir in @(Get-ChildItem -LiteralPath (Join-Path $scopeBase $d) -ErrorAction SilentlyContinue | Sort-Object Name)) {
      $md = Join-Path $dir.FullName 'SKILL.md'
      if (-not (Test-Path -LiteralPath $md -PathType Leaf) -or -not $seen.Add($dir.Name)) { continue }
      if ("$(Get-Content -Raw -LiteralPath $md)" -notmatch '(?s)\A---\r?\n(.*?)\r?\n---') { continue }
      if ($Matches[1] -notmatch '(?m)^[ \t]+requires:[ \t]*[''"]?([a-z0-9, -]+)') { continue }
      $missing = @($Matches[1] -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -notin $planned -and -not (Test-Installed $_ $scopeBase $scopeDirs) -and -not (Test-Installed $_ $userHome $homeDirs) })
      if ($missing.Count -gt 0) { [ordered]@{ skill = $dir.Name; missing = $missing } }
    }
  }
}

# Skills of the target scope under an old name: listed with both commands, nothing is removed
function Add-OldSkillNote {
  $flag = if ($Global) { ' -g' } else { '' }
  $spec = $source + $(if ($Ref) { "#$Ref" } else { '' })
  foreach ($id in $renamed.Keys) {
    foreach ($kind in 'implementation', 'test') {
      $old = "$id-$kind"; $new = "$($renamed[$id])-$kind"
      if (Test-Installed $old $scopeBase $scopeDirs) { $notes.Add("$old is renamed to ${new}: run ``npx skills remove $old$flag``, then ``npx skills add $spec --skill $new$flag`` (see $guide)") }
    }
  }
}

# User-trusted locations first; a project-local copy is repository code
function Find-Detect {
  foreach ($d in $homeDirs) {
    $p = Join-Path $userHome "$d/detect-techstack/scripts/Detect-TechStack.ps1"
    if (Test-Path $p) { return $p }
  }
  foreach ($d in $projectDirs) {
    $p = Join-Path (Get-Location) "$d/detect-techstack/scripts/Detect-TechStack.ps1"
    if (Test-Path $p) {
      if ($TrustProject) { return $p }
      $notes.Add("detect-techstack found only in the project ($d): not run because it is repository code. Pass -TrustProject to run it, or -Groups.")
      return $null
    }
  }
  return $null
}

if ($Update) {
  $scopeArgs = @(if ($Global) { '-g' })
  $checkOut = @(& npx -y skills check @scopeArgs 2>&1 | ForEach-Object { "$_" })
  $checkExit = $LASTEXITCODE
  # npx skills check: exit 0 = nothing to update, 1 = an update exists; anything else is a failure
  $checkFailed = $checkExit -notin 0, 1
  if ($checkFailed) { $notes.Add("npx skills check failed (exit $checkExit)") }
  $updateArgs = @('-y', 'skills', 'update') + $scopeArgs
  $uResult = [ordered]@{ dryRun = [bool]$DryRun; scope = $(if ($Global) { 'global' } else { 'project' }); check = $checkOut; updated = $false }
  $uResult.commands = @('npx ' + ($updateArgs -join ' '))
  $newMembers = @(); $newCmds = @(); $uFailed = $checkFailed
  if (-not $DryRun -and -not $uFailed) {
    & npx @updateArgs 2>&1 | ForEach-Object { [Console]::Error.WriteLine("$_") }
    if ($LASTEXITCODE -ne 0) { $uFailed = $true; $notes.Add("npx skills update failed (exit $LASTEXITCODE)") } else { $uResult.updated = $true }
    if (-not $uFailed) {
      # new process: the updated skills-manage ships the refreshed groups.json
      $g = if ($Groups) { $Groups } else { @($groupMap.Keys | Where-Object { $_ -notin @('skill-tooling') } | Where-Object { $gn = $_; @($groupMap[$gn] | Where-Object { Test-Installed $_ $scopeBase $scopeDirs }).Count -gt 0 } | Sort-Object) }
      # the vault groups have no members here: an installed skill of their name prefix proposes vault-setup
      if (-not $Groups) { $g = @($g) + @('vault', 'school' | Where-Object { Test-Installed "$_-*" $scopeBase $scopeDirs }) }
      if ($g.Count -gt 0) {
        $cArgs = @('-NoProfile', '-File', $PSCommandPath, '-DryRun', '-Groups', ($g -join ','), '-Agents', ($Agents -join ','))
        if ($Global) { $cArgs += '-Global' }
        if ($Ref) { $cArgs += @('-Ref', $Ref) }
        $errFile = [System.IO.Path]::GetTempFileName()
        try {
          $childOut = (& pwsh @cArgs 2>$errFile | Out-String)
          $childExit = $LASTEXITCODE
          $childErr = (Get-Content -Raw -LiteralPath $errFile -ErrorAction SilentlyContinue)
        } finally { Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue }
        $child = $null
        if ($childExit -eq 0) { try { $child = $childOut | ConvertFrom-Json -ErrorAction Stop } catch { $child = $null } }
        if ($childExit -ne 0 -or $null -eq $child) {
          $uFailed = $true
          $detail = if ($childErr -and $childErr.Trim()) { $childErr.Trim() } elseif ($childOut -and $childOut.Trim()) { $childOut.Trim() } else { 'no output' }
          $notes.Add("new-member check after the update failed (exit $childExit): $detail")
        } else {
          $newMembers = @(@($child.wouldInstall) | Where-Object { $null -ne $_ }); $newCmds = @(@($child.commands) | Where-Object { $null -ne $_ })
        }
      }
    }
  } elseif ($DryRun) { $notes.Add('Dry run: new group members are proposed after the update, with the refreshed group definition.') }
  $uResult.newMembers = $newMembers
  $uResult.newMemberCommands = $newCmds
  $uResult.missingRequirements = @(Get-MissingRequirement @())
  Add-OldSkillNote
  $uResult.notes = @($notes)
  $uResult | ConvertTo-Json -Depth 4
  if ($uFailed) { exit 1 }
  exit 0
}

$wanted = [System.Collections.Generic.List[string]]::new()
function Add-Group([string]$g) {
  $members = if ($presets.ContainsKey($g)) { $presets[$g] } else { @($g) }
  foreach ($m in $members) { if (-not $wanted.Contains($m)) { $wanted.Add($m) } }
}

if ($Groups) {
  $Groups | ForEach-Object { Add-Group $_ }
} else {
  if ($Global) {
    $notes.Add('Global install without -Groups proposes only the base groups (no stack detection). Pass -Groups (e.g. core, ts) for more.')
  } else {
    $detect = Find-Detect
    $langMap = @{ ts = 'ts'; js = 'ts'; typescript = 'ts'; javascript = 'ts'; py = 'py'; python = 'py'; cs = 'dotnet'; csharp = 'dotnet'; rs = 'rs'; rust = 'rs'; go = 'go'; kt = 'kt'; kotlin = 'kt'; swift = 'swift' }
    if ($detect) {
      try {
        $out = & pwsh -NoProfile -File $detect -ProjectRoot . 2>$null | Out-String
        if ($LASTEXITCODE -ne 0) { throw "exit $LASTEXITCODE" }
        $report = $out | ConvertFrom-Json -ErrorAction Stop
        foreach ($l in @($report.languages)) {
          $k = "$l".ToLowerInvariant()
          if ($langMap.ContainsKey($k)) { Add-Group $langMap[$k] }
        }
        if (@($report.frameworks) -contains 'angular') { Add-Group 'ng' }
      } catch {
        $wanted.Clear()
        $notes.Add("detect-techstack failed ($($_.Exception.Message)): only base groups resolved. Pass -Groups for stack groups.")
      }
    } elseif (-not ($notes | Where-Object { $_ -like 'detect-techstack found only*' })) {
      $notes.Add('detect-techstack not installed: only base groups resolved. Pass -Groups for stack groups.')
    }
  }
  # A notes vault: .nixe/ or .obsidian/ and no build file; school and teacher by their profile file
  if (-not $Global) {
    $buildFiles = 'package.json', 'pyproject.toml', 'setup.py', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Package.swift', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Gemfile', 'composer.json', 'CMakeLists.txt', 'Makefile'
    $hasBuild = @($buildFiles | Where-Object { Test-Path -LiteralPath (Join-Path (Get-Location) $_) -PathType Leaf }).Count -gt 0 -or
      @(Get-ChildItem -LiteralPath (Get-Location) -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.sln', '.slnx', '.csproj', '.fsproj', '.vbproj' }).Count -gt 0
    $isVault = (Test-Path -LiteralPath (Join-Path (Get-Location) '.nixe') -PathType Container) -or (Test-Path -LiteralPath (Join-Path (Get-Location) '.obsidian') -PathType Container)
    if ($isVault -and -not $hasBuild) {
      Add-Group 'vault'
      $notes.Add('Notes vault detected (.nixe/ or .obsidian/, no build file): proposing vault.')
      $files = $null
      $config = Join-Path (Get-Location) '.nixe/config.json'
      if (Test-Path -LiteralPath $config -PathType Leaf) {
        try { $files = (Get-Content -Raw -LiteralPath $config | ConvertFrom-Json -AsHashtable -ErrorAction Stop)['files'] }
        catch { $notes.Add('.nixe/config.json is not valid JSON: school and teacher are detected by their files only.') }
      }
      $profileFiles = [ordered]@{ school = @('Profile.md'); teacher = @('Teacher.md', 'Lehrkraft.md') }
      foreach ($p in $profileFiles.Keys) {
        $found = @($profileFiles[$p] | Where-Object { Test-Path -LiteralPath (Join-Path (Get-Location) $_) -PathType Leaf })
        $why = if ($files -is [System.Collections.IDictionary] -and $files.Contains("$p-profile")) { "files.$p-profile in .nixe/config.json" } elseif ($found) { $found[0] }
        if ($why) {
          Add-Group $p
          $notes.Add("$why found: proposing $p.")
        }
      }
    }
  }
  # Base groups: proposed when their marker skill is missing from the user's skill directories
  $marker = [ordered]@{ shared = 'detect-techstack'; github = 'github-issue'; delivery = 'deliver' }
  foreach ($k in $marker.Keys) {
    if (-not (Test-Installed $marker[$k] $userHome $homeDirs)) { Add-Group $k }
  }
  if ($wanted.Count -eq 0) { $notes.Add('The base groups are already installed globally and no stack was detected: nothing to propose.') }
}

# Skills of the wanted groups, already installed ones skipped
$skills = [System.Collections.Generic.List[string]]::new()
$skipped = [System.Collections.Generic.List[string]]::new()
foreach ($g in $wanted) {
  if ($vaultProfiles.Contains($g)) { continue }
  foreach ($s in $groupMap[$g]) {
    if ($skills.Contains($s) -or $skipped.Contains($s)) { continue }
    if (Test-Installed $s $scopeBase $scopeDirs) { $skipped.Add($s) } else { $skills.Add($s) }
  }
}

$useCopy = $Copy -or $IsWindows
if ($IsWindows -and -not $Copy) { $notes.Add('Windows: installing as copies (--copy); symlinks need Developer Mode. npx skills update refreshes the copies.') }
$common = @()
foreach ($a in $Agents) { $common += @('-a', $a) }
$common += '-y'
if ($Global) { $common += '-g' }
if ($useCopy) { $common += '--copy' }

$calls = [System.Collections.Generic.List[object]]::new()
if ($skills.Count -gt 0) {
  $spec = $source + $(if ($Ref) { "#$Ref" } else { '' })
  $calls.Add([ordered]@{ name = $source; skills = @($skills); args = @('-y', 'skills', 'add', $spec) + @($skills | ForEach-Object { '--skill', $_ }) + $common })
}
$profiles = @($vaultProfiles.Keys | Where-Object { $wanted.Contains($_) } | ForEach-Object { $vaultProfiles[$_] })
if ($profiles.Count -gt 0) {
  # school and teacher bring their own vault skills; para only on request
  if ($profiles.Count -gt 1) { $profiles = @($profiles | Where-Object { $_ -ne 'para' }) }
  # an installed vault-setup is kept only when it is the one of GravionLabs/nixe: the one of GravionLabs/skills
  # installs from there and has no teacher profile
  $hasSetup = Test-Installed 'vault-setup' $scopeBase $scopeDirs
  if ($hasSetup -and (Get-LockSource 'vault-setup') -eq $vaultSource) {
    $skipped.Add('vault-setup')
  } else {
    if ($hasSetup) { $notes.Add("The installed vault-setup is not recorded as from ${vaultSource}: it is installed again from there; then ``/vault-setup update`` moves vault skills installed from $source.") }
    $calls.Add([ordered]@{ name = $vaultSource; skills = @('vault-setup'); args = @('-y', 'skills', 'add', $vaultSource, '--skill', 'vault-setup') + $common })
  }
  $run = ($profiles | ForEach-Object { "``/vault-setup $_``" }) -join ', then '
  $notes.Add("The vault skills come from ${vaultSource}: run $run in the vault to install them (needs Nixe 1.26.0 or newer).")
  if ($profiles -notcontains 'para') { $notes.Add('For the PARA vault skills also run `/vault-setup para` (it adds the PARA folders).') }
}
$deps = [System.Collections.Generic.List[string]]::new()
foreach ($g in $wanted) {
  if (-not $external.ContainsKey($g)) { continue }
  $e = $external[$g]
  $missing = @($e.skills | Where-Object { -not (Test-Installed $_ $scopeBase $scopeDirs) })
  $deps.Add("$($e.source.Split('#')[0]) ($($e.skills -join ', '))")
  if ($missing.Count -eq 0) { $e.skills | ForEach-Object { $skipped.Add($_) }; continue }
  $calls.Add([ordered]@{ name = $e.source; skills = $missing; args = @('-y', 'skills', 'add', $e.source) + @($missing | ForEach-Object { '--skill', $_ }) + $common })
}

$done = [System.Collections.Generic.List[string]]::new()
$commands = [System.Collections.Generic.List[string]]::new()
$failed = $null
foreach ($c in $calls) {
  $commands.Add('npx ' + (($c.args | ForEach-Object { if ($_ -match '[\s*]') { "'$_'" } else { $_ } }) -join ' '))
  if ($failed) { continue }
  if (-not $DryRun) {
    $argv = $c.args
    & npx @argv 2>&1 | ForEach-Object { [Console]::Error.WriteLine("$_") }
    if ($LASTEXITCODE -ne 0) { $failed = $c.name; $notes.Add("npx skills add failed for $($c.name) (exit $LASTEXITCODE)"); continue }
  }
  $c.skills | ForEach-Object { $done.Add($_) }
}

# .agents/ holds the installed skills of OpenCode and Copilot and the committed project config
$gitignore = Join-Path $scopeBase '.gitignore'
if (-not $Global -and (Test-Path -LiteralPath $gitignore -PathType Leaf)) {
  $gi = @(Get-Content -LiteralPath $gitignore | ForEach-Object { $_.Trim() })
  if (@($gi | Where-Object { $_ -match '^/?\.agents(/(\*{1,2})?)?$' }).Count -gt 0) {
    $notes.Add('.gitignore ignores .agents/: that hides the installed skills (.agents/skills/), the project config (.agents/config.json) and the committed lessons (.agents/lessons/). Remove the line, or keep them with !.agents/skills/, !.agents/config.json and !.agents/lessons/.')
  }
  if (@($gi | Where-Object { $_ -match '^/?\.agents/proof/?$' }).Count -eq 0) {
    $notes.Add('.gitignore lacks .agents/proof/: add it (next to the !.agents/lessons/ exception), the proof of a delivery is never committed.')
  }
}

if (-not $failed -and $wanted.Contains('delivery') -and (Get-Command poimen -CommandType Application -ErrorAction SilentlyContinue)) {
  $notes.Add('poimen is installed: after the install, `/poimen-setup` adds the runner deliver-loop and the labels of these skills to its settings. It is not run here.')
}

Add-OldSkillNote
$result = [ordered]@{ dryRun = [bool]$DryRun; groups = @($wanted) }
$result[$(if ($DryRun) { 'wouldInstall' } else { 'installed' })] = @($done)
$result.skipped = @($skipped)
$result.failed = $failed
$result.missingRequirements = @(Get-MissingRequirement @($done))
$result.commands = @($commands)
$result.dependencies = @($deps)
$result.notes = @($notes)
$result | ConvertTo-Json -Depth 4

if ($failed) { exit 1 }
