<#
.SYNOPSIS
  Renders the generated blocks of ROADMAP.md from the roadmap state; shows the diff, writes only with -Write.
.DESCRIPTION
  -State: the JSON of Get-RoadmapState.ps1 (schema/roadmap-state.schema.json) or the path of a file holding it.
  -Path: the ROADMAP.md to update; a missing file starts from templates/ROADMAP.md. Only text between
  `<!-- roadmap:begin <key> -->` and `<!-- roadmap:end -->` is replaced (keys: intro, where, later, plan <M>, done <M>); everything
  else is hand-written and kept. A plan block of a milestone that is no longer open is removed, and the milestone's done block is
  inserted at `<!-- roadmap:slot done -->` (no slot: before `## Later`, else at the end). New plan blocks go to `<!-- roadmap:slot plan -->`.
  Plan blocks list Features (ADR 0010); their open PBIs and Bugs add size, `needs-decision` and blockers to the Feature row. A PBI or Bug without a Feature that has the milestone is listed below the Features.
  `later` lists the Features without milestone and the PBIs and Bugs without an open Feature and without a milestone ("unplanned, ships at merge"); one with a milestone is listed in that milestone's plan block.
  A PBI with a `decision:<type>` label is in neither; the `where` row of its parent counts it (`2 decisions open`).
  Output: the unified diff on stdout; the file is written only with -Write. Details: references/roadmap-md.md.
.PARAMETER State
  JSON string or file path.
.PARAMETER Path
  ROADMAP.md to create or update (default ROADMAP.md).
.PARAMETER Write
  Write the file; without it nothing is written.
.PARAMETER Date
  Date of the intro line (default: today, yyyy-MM-dd).
#>
param(
  [Parameter(Mandatory)][string]$State,
  [string]$Path = 'ROADMAP.md',
  [switch]$Write,
  [string]$Date = (Get-Date -Format 'yyyy-MM-dd')
)
$ErrorActionPreference = 'Stop'

function Fail([string]$m) { Write-Error $m -ErrorAction Continue; exit 1 }

$jsonText = if (Test-Path -PathType Leaf $State) { Get-Content -Raw $State } else { $State }
try { $st = $jsonText | ConvertFrom-Json } catch { Fail "-State is not valid JSON: $($_.Exception.Message)" }
if ($null -eq $st.issues -and $null -eq $st.milestones) { Fail '-State has neither issues nor milestones: expected the output of Get-RoadmapState.ps1' }
$issues = @($st.issues)
$milestones = @($st.milestones)

function Get-Key([string]$title) { if ($title -cmatch '^(M[0-9]+(?:\.[0-9]+)*)(?= |$)') { $Matches[1] } else { $title } }
function Get-Num([string]$title) { if ($title -cmatch '^M([0-9]+(?:\.[0-9]+)*)(?= |$)') { $q = @($Matches[1] -split '\.' | ForEach-Object { $_.PadLeft(8, '0') }); (0..7 | ForEach-Object { if ($_ -lt $q.Count) { $q[$_] } else { '00000000' } }) -join '' } else { '' } }
function Get-Cell([string]$s) { ($s -replace '\|', '\|') -replace '\s+', ' ' }
# display width as the Markdown formatter (oxfmt, formerly Biome) counts it: wide (CJK, emoji) characters 2, combining marks and joiners 0
function Get-Width([string]$s) {
  $w = 0
  foreach ($r in $s.EnumerateRunes()) {
    $v = $r.Value
    if ($v -in 0x200B, 0x200D, 0xFE0E, 0xFE0F -or ($v -ge 0x300 -and $v -le 0x36F)) { continue }
    if (($v -ge 0x1100 -and $v -le 0x115F) -or ($v -ge 0x2E80 -and $v -le 0xA4CF -and $v -ne 0x303F) -or ($v -ge 0xAC00 -and $v -le 0xD7A3) -or
      ($v -ge 0xF900 -and $v -le 0xFAFF) -or ($v -ge 0xFE30 -and $v -le 0xFE6F) -or ($v -ge 0xFF00 -and $v -le 0xFF60) -or
      ($v -ge 0xFFE0 -and $v -le 0xFFE6) -or ($v -ge 0x1F300 -and $v -le 0x1F64F) -or ($v -ge 0x1F680 -and $v -le 0x1F6FF) -or ($v -ge 0x1F900 -and $v -le 0x1FAFF) -or
      $v -in 0x231A, 0x231B, 0x23E9, 0x23EA, 0x23EB, 0x23EC, 0x23F0, 0x23F3, 0x2705, 0x270A, 0x270B, 0x2728, 0x274C, 0x274E, 0x2753, 0x2754, 0x2755, 0x2757, 0x2795, 0x2796, 0x2797, 0x26A1, 0x2B50, 0x2B55 -or
      ($v -ge 0x20000 -and $v -le 0x3FFFD)) { $w += 2 } else { $w += 1 }
  }
  $w
}
# tables are padded to the widest cell and the delimiter row to column width, exactly like oxfmt formats them, so `oxfmt --check` leaves them unchanged
function Get-Table([string[]]$head, $rows) {
  $n = $head.Count
  $grid = [System.Collections.Generic.List[object]]::new()
  $grid.Add(@($head | ForEach-Object { [string]$_ }))
  foreach ($r in $rows) { $grid.Add(@($r | ForEach-Object { Get-Cell ([string]$_) })) }
  $widths = @(0..($n - 1) | ForEach-Object { $c = $_; [Math]::Max(3, ($grid | ForEach-Object { Get-Width $_[$c] } | Measure-Object -Maximum).Maximum) })
  $fmt = { param($row) '| ' + ((0..($n - 1) | ForEach-Object { $row[$_] + (' ' * ($widths[$_] - (Get-Width $row[$_]))) }) -join ' | ') + ' |' }
  $out = [System.Collections.Generic.List[string]]::new()
  $out.Add((& $fmt $grid[0]))
  $out.Add('| ' + ((0..($n - 1) | ForEach-Object { '-' * $widths[$_] }) -join ' | ') + ' |')
  for ($k = 1; $k -lt $grid.Count; $k++) { $out.Add((& $fmt $grid[$k])) }
  $out -join "`n"
}
function Get-Why($i) {
  $w = @()
  if (@($i.labels) -contains 'needs-decision') { $w += '`needs-decision`' }
  if (@($i.blockedBy).Count) { $w += 'blocked by ' + ((@($i.blockedBy) | ForEach-Object { if ($_ -is [string]) { $_ } else { "#$_" } }) -join ', ') }
  $w -join '; '
}

# a decision PBI of a map is a question, not work: no rollup and no `later` row, only a count on its parent's `where` row
function Test-Decision($i) { $i.level -eq 'pbi' -and [bool](@($i.labels) -like 'decision:*') }

# only Features are planned (ADR 0010): a PBI or Bug counts towards the open Feature above it, when there is one
$byNumber = @{}
foreach ($i in $issues) { $byNumber[[int]$i.number] = $i }
function Get-Feature($i) {
  $seen = @{}
  $p = $i.parent
  while ($p -and $byNumber.ContainsKey([int]$p) -and -not $seen.ContainsKey([int]$p)) {
    $x = $byNumber[[int]$p]
    if ($x.level -eq 'feature') { return $x }
    $seen[[int]$p] = $true
    $p = $x.parent
  }
}
$kidsOf = @{}
$featureOf = @{}
foreach ($i in ($issues | Where-Object { $_.level -in 'pbi', 'bug' -and -not (Test-Decision $_) } | Sort-Object number)) {
  $f = Get-Feature $i
  if (-not $f) { continue }
  $featureOf[[int]$i.number] = [int]$f.number
  if (-not $kidsOf.ContainsKey([int]$f.number)) { $kidsOf[[int]$f.number] = [System.Collections.Generic.List[object]]::new() }
  $kidsOf[[int]$f.number].Add($i)
}

# a Feature with the labels and blockers of its open PBIs and Bugs: a blocker below another Feature names that Feature, one below itself is dropped
function Get-Rollup($f) {
  $kids = @(if ($kidsOf.ContainsKey([int]$f.number)) { $kidsOf[[int]$f.number] })
  $all = @($f) + $kids
  $blocked = @(foreach ($b in ($all | ForEach-Object { @($_.blockedBy) })) {
      if ($b -is [string]) { $b; continue }
      $n = if ($featureOf.ContainsKey([int]$b)) { $featureOf[[int]$b] } else { [int]$b }
      if ($n -ne [int]$f.number) { $n }
    }) | Select-Object -Unique
  $sizes = @(foreach ($s in 'S', 'M', 'L', '?') {
      $c = @($kids | Where-Object { $(if ($_.size) { $_.size } else { '?' }) -eq $s }).Count
      if ($c) { "$c $s" }
    })
  [pscustomobject]@{
    number    = [int]$f.number
    title     = $f.title
    size      = if ($kids.Count) { $sizes -join ', ' } elseif ($f.size) { $f.size } else { '?' }
    open      = ($kids | ForEach-Object { "#$($_.number)" }) -join ', '
    labels    = @($all | ForEach-Object { @($_.labels) })
    blockedBy = @($blocked)
    milestone = $f.milestone
  }
}
$features = @($issues | Where-Object { $_.level -eq 'feature' } | Sort-Object number | ForEach-Object { Get-Rollup $_ })

$blocks = [ordered]@{}
$blocks['intro'] = "Updated $Date. Last release " + $(if ($st.latestTag) { "``$($st.latestTag)``" } else { 'none yet' }) + '.'

$rows = @(foreach ($i in ($issues | Where-Object { $_.level -in 'epic', 'feature' })) {
  $kids = @($issues | Where-Object { $_.parent -eq $i.number } | ForEach-Object { "#$($_.number)" })
  $decisions = @($issues | Where-Object { $_.parent -eq $i.number -and (Test-Decision $_) }).Count
  $state = if ($kids) { 'open: ' + ($kids -join ', ') } else { 'no open children' }
  if ($decisions) { $state += "; $decisions decision$(if ($decisions -gt 1) { 's' }) open" }
  , @("#$($i.number) $($i.title)", $state, $(if ($i.milestone) { $i.milestone } else { 'not scheduled' }))
})
$blocks['where'] = if ($rows.Count) { Get-Table @('Epic / Feature', 'State', 'Milestone') $rows } else { 'No open Epic or Feature.' }

# Features without a milestone, then the PBIs and Bugs without a Feature and without a milestone (one with a milestone is listed in it)
$later = @(
  foreach ($f in ($features | Where-Object { -not $_.milestone })) {
    $why = Get-Why $f
    , @("#$($f.number)", $f.title, $(if ($why) { $why } else { 'no milestone' }))
  }
  foreach ($i in ($issues | Where-Object { $_.level -in 'pbi', 'bug' -and -not (Test-Decision $_) -and -not $featureOf.ContainsKey([int]$_.number) -and -not $_.milestone })) {
    , @("#$($i.number)", $i.title, ((@('unplanned, ships at merge', (Get-Why $i)) | Where-Object { $_ }) -join '; '))
  }
)
$blocks['later'] = if ($later.Count) { Get-Table @('Issue', 'Title', 'Why later') $later } else { 'Nothing waits without a milestone.' }

# blockers inside the milestone first, otherwise by number
function Get-PlanOrder($items) {
  $nums = @($items | ForEach-Object { [int]$_.number })
  $left = [System.Collections.Generic.List[object]]::new()
  foreach ($x in ($items | Sort-Object number)) { $left.Add($x) }
  $done = @{}
  $out = @()
  while ($left.Count) {
    $next = $left | Where-Object { -not (@($_.blockedBy) | Where-Object { $_ -isnot [string] -and $nums -contains [int]$_ -and -not $done.ContainsKey([int]$_) }) } | Select-Object -First 1
    if (-not $next) { $next = $left[0] }
    $out += $next
    $done[[int]$next.number] = $true
    [void]$left.Remove($next)
  }
  $out
}

foreach ($m in ($milestones | Sort-Object { Get-Num $_.title }, { $_.title })) {
  $key = Get-Key $m.title
  if ($m.state -eq 'closed') {
    $list = @($m.issues)
    $body = if ($list.Count) { Get-Table @('Issue', 'Title') ($list | ForEach-Object { , @("#$($_.number)", $_.title) }) } else { 'No issues listed.' }
    $blocks["done $key"] = "## Done in $($m.title)`n`n$body"
  }
  else {
    $items = @($features | Where-Object { $_.milestone -eq $m.title })
    $n = 0
    $plan = @(foreach ($i in (Get-PlanOrder $items)) {
      $n++
      , @($n, "#$($i.number)", $i.title, $i.size, $i.open, (Get-Why $i))
    })
    $prog = "Progress: $($m.progress) % ($($m.closed) of $($m.open + $m.closed) issues closed)."
    $body = if ($plan.Count) { Get-Table @('Order', 'Feature', 'Title', 'Size', 'Open PBIs and Bugs', 'Depends on / decision') $plan } else { 'No open Features.' }
    # a PBI or Bug without a Feature that is planned into this milestone (ADR 0010, decision 11); a release-test is not listed
    $own = @($issues | Where-Object { $_.level -in 'pbi', 'bug' -and -not (Test-Decision $_) -and -not $featureOf.ContainsKey([int]$_.number) -and $_.milestone -eq $m.title -and @($_.labels) -notcontains 'release-test' } | Sort-Object number |
        ForEach-Object { , @("#$($_.number)", $_.title, $(if ($_.size) { $_.size } else { '?' }), (Get-Why $_)) })
    if ($own.Count) { $body += "`n`nPBIs and Bugs without a Feature:`n`n" + (Get-Table @('Issue', 'Title', 'Size', 'Depends on / decision') $own) }
    $blocks["plan $key"] = "## $($m.title)`n`n$prog`n`n$body"
  }
}

$full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
$exists = Test-Path -PathType Leaf $full
$source = if ($exists) { $full } else { Join-Path $PSScriptRoot '../templates/ROADMAP.md' }
$text = (Get-Content -Raw $source) -replace "`r`n", "`n"
$old = if ($exists) { $text } else { '' }

# block keys are compared by numeric value (`done M1` = `done M001`); a matched block is rewritten to the key of the state
function Get-NormKey([string]$k) {
  if ($k -cmatch '^(?<kind>plan|done) M(?<n>[0-9]+(?:\.[0-9]+)*)$') { "$($Matches.kind) M" + ((@($Matches.n -split '\.' | ForEach-Object { [int]$_ })) -join '.') } else { $k }
}
$byNorm = @{}
foreach ($k in $blocks.Keys) { $byNorm[(Get-NormKey $k)] = $k }

$seen = @{}
$blockRx = '(?s)<!-- roadmap:begin (?<key>[^>]+?) -->\n(?<body>.*?)<!-- roadmap:end -->\n?'
$sb = [System.Text.StringBuilder]::new()
$pos = 0
foreach ($mt in [regex]::Matches($text, $blockRx)) {
  [void]$sb.Append($text.Substring($pos, $mt.Index - $pos))
  $pos = $mt.Index + $mt.Length
  $key = $mt.Groups['key'].Value.Trim()
  $norm = Get-NormKey $key
  if ($byNorm.ContainsKey($norm) -and -not $seen.ContainsKey($byNorm[$norm])) { $key = $byNorm[$norm] }
  if ($blocks.Contains($key)) {
    $seen[$key] = $true
    [void]$sb.Append("<!-- roadmap:begin $key -->`n`n$($blocks[$key])`n`n<!-- roadmap:end -->`n")
  }
  # a plan block of a milestone that is no longer open is dropped: its done block takes over
  elseif ($key -notlike 'plan *') { [void]$sb.Append($mt.Value) }
}
$text = $sb.Append($text.Substring($pos)).ToString()

function Add-Block([string]$text, [string]$key, [string]$slot) {
  $b = "<!-- roadmap:begin $key -->`n`n$($blocks[$key])`n`n<!-- roadmap:end -->`n`n"
  $sl = "<!-- roadmap:slot $slot -->"
  if ($text.Contains($sl)) { return $text.Replace($sl, $b + $sl) }
  $at = $text.IndexOf("`n## Later")
  if ($at -ge 0) { return $text.Insert($at + 1, $b) }
  $text.TrimEnd("`n") + "`n`n" + $b
}
foreach ($key in $blocks.Keys) {
  if ($seen.ContainsKey($key)) { continue }
  if ($key -like 'done *') { $text = Add-Block $text $key 'done' }
  elseif ($key -like 'plan *') { $text = Add-Block $text $key 'plan' }
  else { [Console]::Error.WriteLine("roadmap: block '$key' not found in $Path, left out") }
}
$text = ($text -replace "\n{3,}", "`n`n").TrimEnd("`n") + "`n"

if ($text -eq $old) { 'roadmap: ROADMAP.md is current, nothing to write'; exit 0 }

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('roadmap-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  [System.IO.File]::WriteAllText("$tmp/old", $old)
  [System.IO.File]::WriteAllText("$tmp/new", $text)
  $diff = & git diff --no-index --no-color -- "$tmp/old" "$tmp/new" 2>$null
  ($diff | Select-Object -Skip 4) -join "`n"
}
finally { Remove-Item -Recurse -Force $tmp }

if ($Write) {
  [System.IO.File]::WriteAllText($full, $text)
  "roadmap: wrote $Path"
}
else { "roadmap: dry run, $Path not written (use -Write after approval)" }
