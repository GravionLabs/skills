<#
.SYNOPSIS
  Switches the merge queue on (or off) in the branch rulesets of a repository; prints one JSON object.
.DESCRIPTION
  Takes every active branch ruleset that targets the default branch or refs/heads/release/** and requires status
  checks, and adds the rule merge_queue: method from the pull_request rule of the ruleset, else MERGE for the default
  branch and SQUASH for release/**. Before the first write every required check must be reported by a job of a workflow
  that runs on merge_group, else it writes nothing and exits 1. Where GitHub offers no merge queue (user-owned, or
  private without Enterprise Cloud) it writes nothing and exits 0. With the rule on the default branch it also sets
  merge_commit_title=PR_TITLE and merge_commit_message=PR_BODY of the repository. Needs admin rights.
  Output: { repository, whatIf, rulesets: [{ id, name, status, reason?, change? }], settings }; status is added,
  unchanged, removed or skipped; settings is set, unchanged or null (not applicable).
  Details: references/merge-queue.md.
.PARAMETER Repository
  owner/repo. Default: the repository of the current directory.
.PARAMETER Remove
  Takes the rule out again; the repository settings stay.
.PARAMETER WhatIf
  Prints the change and writes nothing.
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$Repository,
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'

function Fail([string]$m) { Write-Error $m -ErrorAction Continue; exit 1 }

# gh api; returns @{ ok; text } and never throws.
function Invoke-Api([string[]]$a, $body) {
  $out = if ($null -ne $body) { $body | ConvertTo-Json -Depth 20 | & gh api @a --input - 2>&1 } else { & gh api @a 2>&1 }
  @{ ok = ($LASTEXITCODE -eq 0); text = ($out | Out-String).Trim() }
}
function Get-Api([string]$path) {
  $r = Invoke-Api @($path)
  if (-not $r.ok) { Fail "gh api $path failed: $($r.text)" }
  $r.text | ConvertFrom-Json -Depth 20
}

# The lines of a YAML mapping below a top-level key, comments and blank lines dropped.
function Get-Block([string[]]$lines, [string]$key) {
  $in = $false
  foreach ($line in $lines) {
    if ($line -match '^\s*(#.*)?$') { continue }
    if ($line -match '^\S') { $in = $line -match "^[`"']?$key[`"']?\s*:"; continue }
    if ($in) { $line }
  }
}

function Test-MergeGroup([string[]]$lines) {
  $inline = $lines | Where-Object { $_ -match "^[`"']?on[`"']?\s*:\s*[^\s#]" } | Select-Object -First 1
  if ($inline) { return ($inline -replace '\s#.*$') -match '\bmerge_group\b' }
  $block = @(Get-Block $lines 'on')
  if (-not $block) { return $false }
  $indent = ($block[0] -replace '\S.*$').Length
  [bool]($block | Where-Object { $_ -match "^ {$indent}(- +)?[`"']?merge_group[`"']?\s*(:|#|$)" })
}

# The jobs of a workflow: the check name each reports, as a regex, and whether it is a literal name.
function Get-JobPatterns([string[]]$lines) {
  $block = @(Get-Block $lines 'jobs')
  if (-not $block) { return }
  $indent = ($block[0] -replace '\S.*$').Length
  $jobs = [System.Collections.Generic.List[hashtable]]::new()
  $child = 0
  foreach ($line in $block) {
    $depth = ($line -replace '\S.*$').Length
    if ($depth -eq $indent -and $line -match '^\s*([\w-]+)\s*:') {
      $jobs.Add(@{ id = $Matches[1]; name = $null; reusable = $false; matrix = $false }); $child = 0
      continue
    }
    if (-not $jobs.Count) { continue }
    if (-not $child) { $child = $depth }
    $job = $jobs[$jobs.Count - 1]
    if ($depth -gt $child -and $line -match '^\s*matrix\s*:') { $job.matrix = $true }
    if ($depth -ne $child) { continue }
    if ($line -match '^\s*uses\s*:') { $job.reusable = $true }
    if ($line -match '^\s*name\s*:\s*(.+?)\s*$') {
      $v = $Matches[1]
      $job.name = if ($v -match '^"([^"]*)"') { $Matches[1] } elseif ($v -match "^'([^']*)'") { $Matches[1] } else { $v -replace '\s+#.*$' }
    }
  }
  foreach ($job in $jobs) {
    $name = if ($job.name) { $job.name } else { $job.id }
    $parts = $name -split '\$\{\{.*?\}\}'
    # A name that is only an expression would match every check.
    if (-not ($parts -join '').Trim()) { continue }
    $regex = ($parts | ForEach-Object { [regex]::Escape($_) }) -join '.+'
    if ($job.matrix -and $parts.Count -eq 1) { $regex += '( \(.+\))?' }
    if ($job.reusable) { $regex += ' / .+' }
    @{ regex = "^$regex`$"; literal = ($parts.Count -eq 1) }
  }
}

$workflowCache = @{}
function Get-Workflows([string]$ref) {
  if ($workflowCache.ContainsKey($ref)) { return $workflowCache[$ref] }
  $r = Invoke-Api @("repos/$Repository/contents/.github/workflows?ref=$ref")
  if (-not $r.ok -and $r.text -notmatch 'HTTP 404') { Fail "cannot read the workflows of $Repository at ${ref}: $($r.text)" }
  $files = if ($r.ok) { @($r.text | ConvertFrom-Json) | Where-Object { $_.name -match '\.ya?ml$' } } else { @() }
  $workflowCache[$ref] = @(foreach ($f in $files) {
      $content = (Get-Api "repos/$Repository/contents/$($f.path)?ref=$ref").content
      $lines = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($content -replace '\s'))) -split '\r?\n'
      @{ path = $f.path; mergeGroup = (Test-MergeGroup $lines); jobs = @(Get-JobPatterns $lines) }
    })
  $workflowCache[$ref]
}

# $null when the check is reported in a merge group, else why not.
function Test-Check([string]$check, [string]$ref) {
  $all = @(Get-Workflows $ref)
  $found = @($all | Where-Object { $_.jobs | Where-Object { $_.literal -and $check -cmatch $_.regex } })
  if (-not $found) { $found = @($all | Where-Object { $_.jobs | Where-Object { $check -cmatch $_.regex } }) }
  if (-not $found) { return "required check '$check': no workflow on '$ref' has a job that reports it" }
  if ($found | Where-Object { $_.mergeGroup }) { return $null }
  "required check '$check': workflow $(($found.path) -join ', ') on '$ref' does not run on merge_group"
}

if (-not $Repository) {
  $Repository = (& gh repo view --json nameWithOwner --jq .nameWithOwner 2>$null | Out-String).Trim()
  if (-not $Repository) { Fail 'no repository: run in a checkout or pass -Repository <owner/repo>' }
}
if ($Repository -notmatch '^[\w.-]+/[\w.-]+$') { Fail "invalid repository '$Repository'" }

function Write-Result($rulesets, $settings) {
  [ordered]@{ repository = $Repository; whatIf = [bool]$WhatIfPreference; rulesets = @($rulesets); settings = $settings } |
    ConvertTo-Json -Depth 10
}

$repo = Get-Api "repos/$Repository"
$default = $repo.default_branch

$unavailable = $null
if ($repo.owner.type -eq 'User') {
  $unavailable = 'no merge queue: the repository is owned by a user, not an organization'
}
elseif ($repo.private) {
  $r = Invoke-Api @("orgs/$($repo.owner.login)")
  $plan = if ($r.ok) { ($r.text | ConvertFrom-Json).plan.name }
  if ($plan -and $plan -ne 'enterprise') { $unavailable = "no merge queue: private repository on the plan '$plan', not Enterprise Cloud" }
}

$list = Invoke-Api @("repos/$Repository/rulesets?includes_parents=false&per_page=100")
if (-not $list.ok) {
  if ($list.text -notmatch 'Upgrade to GitHub') { Fail "cannot read the rulesets of ${Repository}: $($list.text)" }
  [ordered]@{ repository = $Repository; whatIf = [bool]$WhatIfPreference; rulesets = @(); settings = $null
    reason = 'skipped: GitHub offers no rulesets for this repository' } | ConvertTo-Json
  exit 0
}

# Every ruleset is read and checked before the first write.
$plans = @()
$failures = @()
foreach ($entry in @($list.text | ConvertFrom-Json) | Where-Object { $_.target -eq 'branch' -and $_.enforcement -eq 'active' }) {
  $set = Get-Api "repos/$Repository/rulesets/$($entry.id)"
  $include = @($set.conditions.ref_name.include)
  $onDefault = [bool]($include | Where-Object { $_ -in '~DEFAULT_BRANCH', "refs/heads/$default" })
  $onRelease = [bool]($include | Where-Object { $_ -like 'refs/heads/release/*' })
  if (-not ($onDefault -or $onRelease)) { continue }

  $rules = @($set.rules)
  $current = $rules | Where-Object type -EQ 'merge_queue'
  $plan = @{ set = $set; onDefault = $onDefault; rules = $null; result = [ordered]@{ id = $set.id; name = $set.name; status = 'unchanged' } }
  $plans += $plan

  if ($Remove) {
    if ($current) {
      $plan.rules = @($rules | Where-Object type -NE 'merge_queue')
      $plan.result.status = 'removed'
      $plan.result.change = 'remove the rule merge_queue'
    }
    continue
  }

  $checks = @($rules | Where-Object type -EQ 'required_status_checks' | ForEach-Object { $_.parameters.required_status_checks.context })
  $skip = if (-not $checks) { 'requires no status check' } else { $unavailable }
  if ($skip) { $plan.result.status = 'skipped'; $plan.result.reason = $skip; continue }

  $allowed = @($rules | Where-Object type -EQ 'pull_request' | ForEach-Object { $_.parameters.allowed_merge_methods })
  $wanted = if ($onDefault) { 'merge' } else { 'squash' }
  $method = if ($allowed -and $wanted -notin $allowed) { $allowed[0] } else { $wanted }
  $parameters = [ordered]@{
    merge_method                      = $method.ToUpperInvariant()
    grouping_strategy                 = 'ALLGREEN'
    max_entries_to_build              = 5
    max_entries_to_merge              = 5
    min_entries_to_merge              = 1
    min_entries_to_merge_wait_minutes = 0
    check_response_timeout_minutes    = 20
  }
  if ($current -and -not ($parameters.Keys | Where-Object { $current.parameters.$_ -ne $parameters[$_] })) { continue }

  # the workflows of the branch the queue builds on: release/next where it exists
  $refs = @()
  if ($onDefault) { $refs += $default }
  if ($onRelease) { $refs += if ((Invoke-Api @("repos/$Repository/branches/release/next")).ok) { 'release/next' } else { $default } }
  foreach ($ref in $refs | Select-Object -Unique) {
    foreach ($check in $checks) {
      $why = Test-Check $check $ref
      if ($why) { $failures += "ruleset '$($set.name)': $why" }
    }
  }
  $rule = [ordered]@{ type = 'merge_queue'; parameters = $parameters }
  $plan.rules = @($rules | Where-Object type -NE 'merge_queue') + $rule
  $plan.result.status = 'added'
  $plan.result.change = $rule
}
if ($failures) { Fail "nothing changed.`n$(($failures | Select-Object -Unique) -join "`n")" }

foreach ($plan in $plans | Where-Object { $_.rules }) {
  if (-not $PSCmdlet.ShouldProcess("ruleset '$($plan.set.name)' of $Repository", "$($plan.result.status) merge_queue") ) { continue }
  $r = Invoke-Api @('-X', 'PUT', "repos/$Repository/rulesets/$($plan.set.id)") @{ rules = $plan.rules }
  if ($r.ok) { continue }
  # GitHub refuses the rule itself where it offers no merge queue (plan, or the branch pattern).
  if ($r.text -notmatch "Invalid rule '?merge_queue") { Fail "writing ruleset '$($plan.set.name)' failed: $($r.text)" }
  $plan.result.status = 'skipped'
  $plan.result.reason = "GitHub refused the rule: $($r.text)"
  $plan.result.Remove('change')
}

$settings = $null
if (-not $Remove -and ($plans | Where-Object { $_.onDefault -and $_.result.status -in 'added', 'unchanged' })) {
  if ($repo.merge_commit_title -eq 'PR_TITLE' -and $repo.merge_commit_message -eq 'PR_BODY') { $settings = 'unchanged' }
  else {
    $settings = 'set'
    if ($PSCmdlet.ShouldProcess($Repository, 'set merge_commit_title=PR_TITLE, merge_commit_message=PR_BODY')) {
      $r = Invoke-Api @('-X', 'PATCH', "repos/$Repository", '-f', 'merge_commit_title=PR_TITLE', '-f', 'merge_commit_message=PR_BODY')
      if (-not $r.ok) { Fail "setting the merge commit title of $Repository failed: $($r.text)" }
    }
  }
}
Write-Result ($plans | ForEach-Object { $_.result }) $settings
