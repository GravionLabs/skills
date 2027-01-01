<#
.SYNOPSIS
  Checks the kache setup of this machine and of one Rust repository. Changes nothing.
.DESCRIPTION
  Checks: kache and its own `kache doctor --probe`, the daemon, the cargo shim in new login shells (kache's, or cargo-slots with kache's next), the cleanup settings, copy-on-write
  between the cache and the repository, and that the workspace has a `target/` of its own. Prints one line per check: ✓ ok, ! warning,
  ✗ problem, with the fix. Exit code 1 when a check is ✗, else 0.
.PARAMETER Path
  Directory of the repository or worktree (default: the working directory). The workspace is <Path> or <Path>/src-tauri.
.PARAMETER Json
  Prints the checks as a JSON array instead of text.
.PARAMETER Help
  Prints this help.
#>
[CmdletBinding()]
param(
  [string]$Path = '.',
  [switch]$Json,
  [switch]$Help
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

if ($Help) { Get-Help -Full $PSCommandPath | Out-String | Write-Output; exit 0 }
if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
  [Console]::Error.WriteLine("Path not found: $Path")
  exit 2
}
$root = (Resolve-Path -LiteralPath $Path).Path
$checks = [System.Collections.Generic.List[object]]::new()

function Add-Check([string]$Name, [string]$Status, [string]$Detail, [string]$Fix = '') {
  $checks.Add([pscustomobject]@{ name = $Name; status = $Status; detail = $Detail; fix = $Fix })
}

function Read-NativeJson([string]$Command, [string[]]$Arguments) {
  try { return (& $Command @Arguments 2>$null | Out-String | ConvertFrom-Json) } catch { return $null }
}

function Test-Doctor {
  $doctor = Read-NativeJson 'kache' @('doctor', '--probe', '--json')
  if (-not $doctor -or -not $doctor.checks) {
    Add-Check 'doctor' 'fail' '`kache doctor --probe --json` gave no report' 'run `kache doctor --probe`; kache 2 or newer is needed'
    return
  }
  $failed = @($doctor.checks | Where-Object { -not $_.pass -and $_.label -ne 'Daemon version' })
  foreach ($c in $failed) {
    Add-Check "doctor: $($c.label)" ($c.optional ? 'warn' : 'fail') "$($c.detail)" "$($c.fix)"
  }
  if (-not $failed) { Add-Check 'doctor' 'ok' "kache $($doctor.version), all checks and the cache probe passed" }

  # optional for kache itself, but without the daemon new worktrees get no cloned dependencies and nothing is cleaned up
  $daemon = $doctor.checks | Where-Object label -EQ 'Daemon version' | Select-Object -First 1
  if ($daemon.pass) { Add-Check 'daemon' 'ok' "$($daemon.detail)" }
  else { Add-Check 'daemon' 'fail' "$($daemon ? $daemon.detail : 'not reported')" 'kache daemon start' }

  $layout = "$(($doctor.checks | Where-Object label -EQ 'Link layout' | Select-Object -First 1).detail)"
  if ($layout -match 'reflinks supported') {
    Add-Check 'copy-on-write' 'ok' 'cache and repository share disk blocks (reflinks supported)'
  } else {
    Add-Check 'copy-on-write' 'warn' "no copy-on-write between cache and repository: $($layout ? $layout : 'not reported')" 'put the repositories and the cache on one APFS, btrfs, XFS or ReFS volume'
  }
}

function Test-SlotShim([string]$Cargo) {
  $item = Get-Item -LiteralPath $Cargo -Force -ErrorAction Ignore
  return [bool]($item -and $item.LinkType -and $item.ResolveLinkTarget($true).Name -eq 'cargo-slots.mts')
}

function Test-Shim {
  if ($IsWindows) { return }
  $login = $env:SHELL ? (Split-Path -Leaf $env:SHELL) : ''
  foreach ($shell in 'zsh', 'bash') {
    if (-not (Get-Command $shell -CommandType Application -ErrorAction Ignore)) { continue }
    $out = @($null | & $shell -lic 'command -v cargo; echo "PATH=$PATH"' 2>$null)
    $found = @($out | Where-Object { $_ -match '/cargo$' -and $_ -notmatch '^PATH=' })[-1]
    $shown = $found
    # the shim that limits concurrent builds runs the next cargo of the PATH: that one has to be kache's
    if ($found -and (Test-SlotShim $found)) {
      $dirs = @("$(@($out -match '^PATH=')[-1])".Substring(5) -split ':' | Where-Object { $_ })
      $found = $dirs | Select-Object -Skip ($dirs.IndexOf((Split-Path -Parent $found)) + 1) | ForEach-Object { "$_/cargo" } |
        Where-Object { (Test-Path -LiteralPath $_ -PathType Leaf) -and -not (Test-SlotShim $_) } | Select-Object -First 1
      $shown = "$shown, then $($found ? $found : 'no other cargo')"
    }
    if ($found -match '/kache/shims/cargo$') { Add-Check "shim: $shell" 'ok' $shown; continue }
    # agents often start through another shell than the user, so the other one is a warning, not silence
    Add-Check "shim: $shell" ($shell -eq $login ? 'fail' : 'warn') "cargo is $($shown ? $shown : 'not found') in a new $shell" "SHELL=$((Get-Command $shell -CommandType Application)[0].Source) kache init -y"
  }
}

function Test-Cleanup {
  foreach ($key in 'cache.auto_clean_superseded_executables', 'cache.auto_clean_idle_targets_days') {
    $value = (Read-NativeJson 'kache' @('config', 'get', $key, '--json')).value
    if ($value -gt 0) { Add-Check $key 'ok' "$value" }
    else { Add-Check $key 'warn' 'off: old build outputs stay in target/' "kache config set --global $key $($key -match 'days' ? 7 : 2)" }
  }
}

function Test-Target {
  $workspace = @($root, (Join-Path $root 'src-tauri')) | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'Cargo.toml') } | Select-Object -First 1
  if (-not $workspace) { Add-Check 'target' 'warn' "no Cargo.toml in $root or its src-tauri/" 'pass the workspace with -Path'; return }
  Push-Location -LiteralPath $workspace
  try { $meta = Read-NativeJson 'cargo' @('metadata', '--no-deps', '--format-version', '1') } finally { Pop-Location }
  if (-not $meta) { Add-Check 'target' 'fail' "cargo metadata failed in $workspace" 'run it there and fix the error'; return }

  $top = $meta.workspace_root.TrimEnd('/', '\') + [IO.Path]::DirectorySeparatorChar
  $foreign = @($meta.target_directory, $meta.build_directory | Where-Object { $_ -and -not $_.StartsWith($top) } | Select-Object -Unique)
  $item = Get-Item -LiteralPath $meta.target_directory -Force -ErrorAction Ignore
  if ($foreign) {
    Add-Check 'target' 'fail' "build output outside the workspace: $($foreign -join ', ')" 'remove CARGO_TARGET_DIR, CARGO_BUILD_BUILD_DIR, build.target-dir and build.build-dir'
  } elseif ($item.LinkType -eq 'SymbolicLink') {
    Add-Check 'target' 'fail' "$($item.FullName) is a link to $($item.Target)" 'remove the link; each worktree needs a target/ of its own'
  } else { Add-Check 'target' 'ok' "$($meta.target_directory) belongs to this worktree only" }
}

Push-Location -LiteralPath $root
try {
  if (Get-Command kache -CommandType Application -ErrorAction Ignore) {
    Test-Doctor
    Test-Shim
    Test-Cleanup
  } else { Add-Check 'kache' 'fail' 'not on PATH' 'cargo install kache --locked, then kache init' }
  Test-Target
} finally { Pop-Location }

if ($Json) { ConvertTo-Json -InputObject @($checks) }
else {
  $mark = @{ ok = '✓'; warn = '!'; fail = '✗' }
  foreach ($c in $checks) {
    Write-Output "$($mark[$c.status]) $($c.name): $($c.detail)"
    if ($c.status -ne 'ok' -and $c.fix) { Write-Output "    fix: $($c.fix)" }
  }
}
exit ([int](@($checks | Where-Object status -EQ 'fail').Count -gt 0))
