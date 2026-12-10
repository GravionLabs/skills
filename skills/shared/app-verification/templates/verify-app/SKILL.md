---
name: verify-<app>
description: 'Launch <app>, check it is healthy, drive it like a user, capture evidence and clean up. Use to verify a change in the running app, "verify <app>", "does <feature> work".'
---

Proves behavior of `<app>` in the running app. Run the sections in order from the repository root; Cleanup runs also after a failure. The features and how to drive each one: `features/README.md` (read the file of the feature you verify).

## Launch

<!-- Prerequisites (services, env variables, seed data), then the start command. Keep the id of what was started. -->

```powershell
$run = Join-Path ([IO.Path]::GetTempPath()) 'verify-<app>'
if (Test-Path "$run/process.json") { throw "a run is active: run Cleanup first ($run)" }
New-Item -ItemType Directory -Force $run | Out-Null
$p = Start-Process <command> -ArgumentList <arguments> -PassThru -RedirectStandardOutput "$run/out.log" -RedirectStandardError "$run/err.log"
@{ id = $p.Id; start = $p.StartTime.Ticks } | ConvertTo-Json | Set-Content "$run/process.json"
```

## Doctor

<!-- A read-only check that answers "is it up and usable": health URL, `--version`, a first page. Wait with a deadline. -->

```powershell
$deadline = (Get-Date).AddSeconds(<timeout>)
while ($true) {
  try { <health check>; break }
  catch { if ((Get-Date) -gt $deadline) { throw "<app> is not healthy: $_" }; Start-Sleep -Seconds 1 }
}
```

## Drive

<!-- The harness and how to call it. The steps of one feature are in its file. -->

```powershell
<harness command>
```

## Evidence

<!-- What proves the result (screenshot, response, log lines, exit code) and how to capture it. -->

```powershell
$evidence = Join-Path ([IO.Path]::GetTempPath()) "verify-<app>-evidence/$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Force $evidence | Out-Null
$run = Join-Path ([IO.Path]::GetTempPath()) 'verify-<app>'
Copy-Item "$run/*.log" $evidence
<capture command>
"evidence: $evidence"
```

## Cleanup

<!-- Stop only what Launch started, by id; remove the run folder, never the evidence. Never stop by process name. -->

```powershell
$run = Join-Path ([IO.Path]::GetTempPath()) 'verify-<app>'
if (Test-Path "$run/process.json") {
  $state = Get-Content "$run/process.json" -Raw | ConvertFrom-Json
  $p = Get-Process -Id $state.id -ErrorAction SilentlyContinue
  # the start time guards against a reused process id
  if ($p -and $p.StartTime.Ticks -eq $state.start) { $p.Kill($true); $p.WaitForExit() }
}
Remove-Item $run -Recurse -Force -ErrorAction SilentlyContinue
```
