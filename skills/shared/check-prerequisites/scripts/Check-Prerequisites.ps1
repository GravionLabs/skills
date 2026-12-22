#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Checks and validates all global prerequisites for the GravionLabs skills.

.DESCRIPTION
    Verifies that required tools are installed: PowerShell, Git, Node.js, npm.
    Optionally checks for optional tools (gh, curl, jq, yq, ast-grep, python).
    ast-grep is required, even without -Full, when the git toplevel (or the working
    directory) has an sgconfig.yml. The binary is `ast-grep`, never `sg` (on Linux
    `sg` is the shadow-utils command).
    actionlint, zizmor and shellcheck are required, even without -Full, when the git
    toplevel (or the working directory) has a .github/workflows/ directory; otherwise
    they are not checked.
    gitleaks is required, even without -Full, when the git toplevel (or the working
    directory) has a .gitleaks.toml; otherwise it is optional (-Full).
    An Android project (the git toplevel or the working directory has
    src-tauri/gen/android/, or a build.gradle(.kts) up to depth 3 that applies
    com.android.application or com.android.library) requires, even without -Full, a
    JDK 17 or newer and the Android SDK; with src-tauri/gen/android also the NDK and
    the four Android targets of rustup. -AutoInstall installs them: JDK 17 with the
    package manager (sudo on Linux), the cmdline-tools (brew on macOS, else the zip
    of dl.google.com checked against a pinned SHA-256) into the SDK folder, which is
    never inside the repository, then accepts the SDK licenses and runs sdkmanager
    for the missing packages (several GB), then rustup target add. It prints the
    ANDROID_HOME, NDK_HOME and JAVA_HOME lines for the shell profile and never
    edits a profile.
    Can auto-install missing tools using platform-specific package managers.

.PARAMETER Full
    Check optional tools in addition to core and runtime prerequisites.

.PARAMETER AutoInstall
    Attempt to automatically install missing tools using platform package managers.

.PARAMETER Limits
    Derive VITEST_MAX_WORKERS from the cores and RAM of the machine,
    max(1, min(floor(cores / 2), floor(RAM in GB / 7.5))), and write it where every
    process of the user reads it: Linux ~/.config/environment.d/ plus
    systemctl --user set-environment, macOS launchctl setenv (the running login session
    only, it does not survive a reboot without -Persist), Windows the user environment.
    Only a differing value is written. Reports running GUI processes without the value.
    Also merges, as text and keeping every other key, Cargo [build] jobs =
    max(2, floor(cores / 2)) into ~/.cargo/config.toml and org.gradle.workers.max (the
    Vitest value) and org.gradle.daemon.idletimeout=900000 into ~/.gradle/gradle.properties.
    org.gradle.jvmargs is never written.

.PARAMETER Persist
    With -Limits, macOS only: also writes one LaunchAgent plist to ~/Library/LaunchAgents/ that
    runs `launchctl setenv VITEST_MAX_WORKERS <n>` once at each login, so the value survives a
    reboot. Without this switch no plist is ever written. Linux and Windows ignore it with a
    message: their value survives a reboot anyway.

.PARAMETER Remove
    With -Limits, macOS only: undoes -Persist and writes no limit. Deletes the plist, removes the
    agent from the login session (launchctl bootout) and unsets VITEST_MAX_WORKERS. Linux and
    Windows ignore it with a message and change nothing.

.PARAMETER Check
    Like -Limits, but changes nothing (also with -Persist or -Remove): reports each differing value
    and the state of the LaunchAgent, and exits 1 when a value differs. A LaunchAgent that is not
    installed is no difference.

.EXAMPLE
    pwsh scripts/Check-Prerequisites.ps1
    # Checks core and runtime prerequisites

    pwsh scripts/Check-Prerequisites.ps1 -Full
    # Includes optional tools

    pwsh scripts/Check-Prerequisites.ps1 -AutoInstall
    # Auto-installs missing tools

    pwsh scripts/Check-Prerequisites.ps1 -Limits
    # Sets VITEST_MAX_WORKERS from cores and RAM (-Check only reports)

    pwsh scripts/Check-Prerequisites.ps1 -Limits -Persist
    # macOS: also keeps VITEST_MAX_WORKERS across a reboot (-Limits -Remove undoes it)

.LINK
    https://github.com/GravionLabs/skills/blob/main/site/prerequisites.md
#>
param(
    [switch]$Full,
    [switch]$AutoInstall,
    [switch]$Limits,
    [switch]$Persist,
    [switch]$Remove,
    [switch]$Check,
    [switch]$Help
)

if ($Help) {
    Get-Help $PSCommandPath -Full
    exit 0
}

if (($Persist -or $Remove) -and -not $Limits) {
    Write-Host '✗ -Persist and -Remove only work together with -Limits; nothing was changed.' -ForegroundColor Red
    exit 1
}
if ($Persist -and $Remove) {
    Write-Host '✗ Use either -Persist or -Remove, not both; nothing was changed.' -ForegroundColor Red
    exit 1
}

$results = @{
    core    = @{}
    runtime = @{}
    optional = @{}
    missing = @()
}

# Detect OS
$OS_Windows = $PSVersionTable.Platform -eq 'Win32NT' -or -not $PSVersionTable.Platform
$OS_MacOS = $PSVersionTable.Platform -eq 'Unix' -and (uname -s) -eq 'Darwin'
$OS_Linux = $PSVersionTable.Platform -eq 'Unix' -and (uname -s) -eq 'Linux'

function Get-ToolVersion {
    param([string]$Tool, [string[]]$VersionArgs = @('--version'))
    
    try {
        $cmd = Get-Command $Tool -ErrorAction Stop
        $output = & $cmd @VersionArgs 2>&1 | Select-Object -First 1
        return $output.Trim()
    } catch {
        return $null
    }
}

function Test-Tool {
    param([string]$Tool)
    try {
        $null = Get-Command $Tool -ErrorAction Stop
        return $true
    } catch {
        return $false
    }
}

function Install-Tool {
    param([string]$Tool, [hashtable]$Installers)
    
    if (-not $AutoInstall) { return $false }
    
    $installer = $Installers[$Tool]
    if (-not $installer) { return $false }
    
    Write-Host "  → Attempting to install $Tool..." -ForegroundColor Yellow
    
    try {
        if ($OS_Windows) {
            if (Test-Tool 'winget') {
                & winget install -e --id $installer.winget --silent
            } else {
                Write-Host "    ✗ winget not found. Install manually: $($installer.windows)" -ForegroundColor Red
                return $false
            }
        } elseif ($OS_MacOS) {
            & brew install $installer.brew
        } elseif ($OS_Linux) {
            if (-not ($installer.npm -or $installer.pipx -or $installer.go -or $installer.apt -or $installer.dnf)) {
                Write-Host "    ✗ No package manager entry for $Tool on Linux. See the install hint." -ForegroundColor Red
                return $false
            }
            if ($installer.npm) { & npm install -g $installer.npm } elseif ($installer.pipx) { & pipx install $installer.pipx } elseif ($installer.go) { & go install $installer.go } else { & sudo apt-get install -y $installer.apt 2>/dev/null || & sudo dnf install -y $installer.dnf 2>/dev/null }
        }
        
        # Verify installation
        return Test-Tool $Tool
    } catch {
        Write-Host "    ✗ Installation failed: $_" -ForegroundColor Red
        return $false
    }
}

# ===== Machine limits (-Limits, -Check) =====
# the Vitest worker limit of a machine; the Cargo and Gradle limits reuse it
function Get-VitestMaxWorkers {
    param([int]$Cores, [double]$MemoryGB)

    return [int][Math]::Max(1, [Math]::Min([Math]::Floor($Cores / 2), [Math]::Floor($MemoryGB / 7.5)))
}

# the logical cores and the RAM in GB (1024^3 bytes) of the machine; MemoryGB is 0 when unknown.
# CHECK_PREREQUISITES_PROC replaces /proc (tests)
function Get-MachineResources {
    $cores = [Environment]::ProcessorCount
    $bytes = 0
    try {
        if ($OS_Windows) {
            $bytes = [double](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
        } elseif ($OS_MacOS) {
            $cores = [int]"$(& sysctl -n hw.ncpu)".Trim()
            $bytes = [double]"$(& sysctl -n hw.memsize)".Trim()
        } else {
            if (Test-Tool 'nproc') { $cores = [int]"$(& nproc)".Trim() }
            $meminfo = Join-Path $procRoot 'meminfo'
            $found = [regex]::Match((Get-Content -LiteralPath $meminfo -Raw), 'MemTotal:\s+(\d+)\s*kB')
            if ($found.Success) { $bytes = [double]$found.Groups[1].Value * 1024 }
        }
    } catch {
        $bytes = 0
    }
    return [pscustomobject]@{ Cores = $cores; MemoryGB = $bytes / 1GB }
}

$procRoot = $env:CHECK_PREREQUISITES_PROC ? $env:CHECK_PREREQUISITES_PROC : '/proc'

# the last definition of $Name in ~/.config/environment.d/*.conf (files in byte order, the last one wins), else nothing
function Get-EnvironmentDEntry {
    param([string]$Directory, [string]$Name)

    $names = @(Get-ChildItem -LiteralPath $Directory -File -Filter '*.conf' -ErrorAction SilentlyContinue | ForEach-Object Name)
    [Array]::Sort($names, [StringComparer]::Ordinal)
    $entry = $null
    foreach ($fileName in $names) {
        $file = Join-Path $Directory $fileName
        $lines = @(Get-Content -LiteralPath $file)
        for ($i = 0; $i -lt $lines.Count; $i++) {
            $m = [regex]::Match($lines[$i], "^\s*$([regex]::Escape($Name))\s*=\s*(.*?)\s*$")
            if ($m.Success) { $entry = [pscustomobject]@{ File = $file; Line = $i; Value = $m.Groups[1].Value.Trim('"', "'") } }
        }
    }
    return $entry
}

# the value of $Name in `systemctl --user show-environment`; $null when systemctl is missing or fails
function Get-SystemdUserValue {
    param([string]$Name)

    if (-not (Test-Tool 'systemctl')) { return $null }
    $lines = @(& systemctl --user show-environment 2>$null)
    if ($LASTEXITCODE -ne 0) { return $null }
    $line = $lines | Where-Object { "$_".StartsWith("$Name=") } | Select-Object -Last 1
    return $line ? "$line".Substring($Name.Length + 1) : ''
}

# names of running GUI processes of the user whose environment lacks $Name=$Value; empty on Windows (not readable)
function Get-GuiProcessesWithoutValue {
    param([string]$Name, [string]$Value)

    $wanted = "$Name=$Value"
    $found = @()
    if ($OS_Linux) {
        # a GUI process has DISPLAY or WAYLAND_DISPLAY; environ of another user's process is not readable
        foreach ($proc in @(Get-ChildItem -LiteralPath $procRoot -Directory -ErrorAction SilentlyContinue | Where-Object Name -Match '^\d+$')) {
            try {
                $environ = [IO.File]::ReadAllText((Join-Path $proc.FullName 'environ')).Split([char]0)
            } catch { continue }
            if (-not ($environ | Where-Object { $_ -match '^(DISPLAY|WAYLAND_DISPLAY)=' })) { continue }
            if ($environ -contains $wanted) { continue }
            $comm = Join-Path $proc.FullName 'comm'
            $found += (Test-Path -LiteralPath $comm) ? "$(Get-Content -LiteralPath $comm -TotalCount 1)".Trim() : $proc.Name
        }
    } elseif ($OS_MacOS) {
        # a GUI process runs from <name>.app/Contents/MacOS; ps -E appends its environment to the command
        $pattern = "(^|\s)$([regex]::Escape($wanted))(\s|$)"
        foreach ($line in @(& ps -Eww -x -o pid= -o command= 2>$null)) {
            $app = [regex]::Match("$line", '([^/]+)\.app/Contents/MacOS/')
            if ($app.Success -and "$line" -notmatch $pattern) { $found += $app.Groups[1].Value }
        }
    }
    return @($found | Sort-Object -Unique)
}

# the Cargo jobs of a machine: max(2, floor(cores / 2))
function Get-CargoJobs {
    param([int]$Cores)

    return [int][Math]::Max(2, [Math]::Floor($Cores / 2))
}

# the Gradle daemon idle timeout in ms (15 minutes)
$gradleIdleTimeout = '900000'

# the text of a file, '' when it does not exist
function Read-ConfigText {
    param([string]$Path)

    return (Test-Path -LiteralPath $Path -PathType Leaf) ? [IO.File]::ReadAllText($Path) : ''
}

# the lines of a text without the final line break, and the line break the text uses (LF when it has none)
function Split-ConfigText {
    param([string]$Text)

    $eol = $Text.Contains("`r`n") ? "`r`n" : "`n"
    $lines = @($Text -split '\r?\n')
    if ($lines.Count -gt 0 -and $lines[-1] -eq '') { $lines = @($lines | Select-Object -SkipLast 1) }
    return [pscustomobject]@{ Lines = $lines; Eol = $eol }
}

function Join-ConfigText {
    param([string[]]$Lines, [string]$Eol)

    return $Lines.Count ? (($Lines -join $Eol) + $Eol) : ''
}

# the line index of `jobs` below [build] (or a top-level build.jobs) in a Cargo config, and the index of the [build] header; -1 when absent.
# The file is read as text: there is no TOML parser
function Find-CargoJobsLine {
    param([string[]]$Lines)

    $section = ''
    $header = -1
    $jobs = -1
    for ($i = 0; $i -lt $Lines.Count; $i++) {
        $line = $Lines[$i]
        if ($line -match '^\s*#') { continue }
        $sectionMatch = [regex]::Match($line, '^\s*\[(\[?)\s*([^\[\]]*?)\s*\]\]?\s*(#.*)?$')
        if ($sectionMatch.Success) {
            $section = $sectionMatch.Groups[1].Value ? "[[$($sectionMatch.Groups[2].Value)]]" : $sectionMatch.Groups[2].Value
            if ($section -eq 'build' -and $header -lt 0) { $header = $i }
            continue
        }
        if (($section -eq 'build' -and $line -match '^\s*jobs\s*=') -or ($section -eq '' -and $line -match '^\s*build\.jobs\s*=')) { $jobs = $i }
    }
    return [pscustomobject]@{ Header = $header; Jobs = $jobs }
}

# the value of `jobs` in [build], $null when not set
function Get-CargoJobsValue {
    param([string]$Text)

    $split = Split-ConfigText $Text
    $found = Find-CargoJobsLine $split.Lines
    if ($found.Jobs -lt 0) { return $null }
    $m = [regex]::Match($split.Lines[$found.Jobs], '=\s*([^#]*?)\s*(#.*)?$')
    return $m.Groups[1].Value.Trim('"', "'")
}

# the text with `jobs` of [build] set to $Value; every other line stays as it is
function Set-CargoJobsText {
    param([string]$Text, [string]$Value)

    $split = Split-ConfigText $Text
    $lines = [Collections.Generic.List[string]]::new([string[]]$split.Lines)
    $found = Find-CargoJobsLine $split.Lines
    if ($found.Jobs -ge 0) {
        $key = $lines[$found.Jobs] -match '^\s*build\.jobs' ? 'build.jobs' : 'jobs'
        $lines[$found.Jobs] = "$key = $Value"
    } elseif ($found.Header -ge 0) {
        $lines.Insert($found.Header + 1, "jobs = $Value")
    } else {
        if ($lines.Count -gt 0 -and $lines[$lines.Count - 1].Trim() -ne '') { $lines.Add('') }
        $lines.Add('[build]')
        $lines.Add("jobs = $Value")
    }
    return Join-ConfigText $lines.ToArray() $split.Eol
}

# the line index of the last definition of $Key in a Java properties text, -1 when absent (the last one wins)
function Find-PropertyLine {
    param([string[]]$Lines, [string]$Key)

    $index = -1
    for ($i = 0; $i -lt $Lines.Count; $i++) {
        if ($Lines[$i] -match "^\s*$([regex]::Escape($Key))\s*[=:\s]") { $index = $i }
    }
    return $index
}

function Get-PropertyValue {
    param([string]$Text, [string]$Key)

    $lines = (Split-ConfigText $Text).Lines
    $index = Find-PropertyLine $lines $Key
    if ($index -lt 0) { return $null }
    return [regex]::Replace($lines[$index], "^\s*$([regex]::Escape($Key))\s*[=:\s]\s*", '').Trim()
}

# the text with $Key set to $Value on the line of its last definition, else appended
function Set-PropertyText {
    param([string]$Text, [string]$Key, [string]$Value)

    $split = Split-ConfigText $Text
    $lines = [Collections.Generic.List[string]]::new([string[]]$split.Lines)
    $index = Find-PropertyLine $split.Lines $Key
    if ($index -ge 0) { $lines[$index] = "$Key=$Value" } else { $lines.Add("$Key=$Value") }
    return Join-ConfigText $lines.ToArray() $split.Eol
}

# the file targets of the Cargo and Gradle limits in the home directory
function Get-ToolLimitTargets {
    param([int]$Cores, [string]$Workers)

    $userHome = $env:HOME ? $env:HOME : $env:USERPROFILE
    $targets = @()

    $cargoFile = Join-Path $userHome '.cargo/config.toml'
    $jobs = "$(Get-CargoJobs $Cores)"
    $cargoText = Read-ConfigText $cargoFile
    # the new text is computed here: a closure cannot call the functions of the script
    $cargoNew = Set-CargoJobsText $cargoText $jobs
    $targets += [pscustomobject]@{
        Name = 'Cargo [build] jobs'
        Value = $jobs
        Where = $cargoFile
        Current = Get-CargoJobsValue $cargoText
        Write = {
            $null = New-Item -ItemType Directory -Path (Split-Path $cargoFile) -Force
            [IO.File]::WriteAllText($cargoFile, $cargoNew)
        }.GetNewClosure()
    }

    # org.gradle.jvmargs is never written: the user-level file wins over the gradle.properties of a project and would replace its heap setting
    $gradleFile = Join-Path $userHome '.gradle/gradle.properties'
    # both keys are set one after the other: the second text builds on the first
    $gradleText = Read-ConfigText $gradleFile
    foreach ($property in @(@('org.gradle.workers.max', $Workers), @('org.gradle.daemon.idletimeout', $gradleIdleTimeout))) {
        $key = $property[0]
        $propertyValue = $property[1]
        $before = $gradleText
        $gradleText = Set-PropertyText $gradleText $key $propertyValue
        $after = $gradleText
        $targets += [pscustomobject]@{
            Name = $key
            Value = $propertyValue
            Where = $gradleFile
            Current = Get-PropertyValue $before $key
            Write = {
                $null = New-Item -ItemType Directory -Path (Split-Path $gradleFile) -Force
                [IO.File]::WriteAllText($gradleFile, $after)
            }.GetNewClosure()
        }
    }
    return $targets
}

# The opt-in LaunchAgent of -Limits -Persist: sets VITEST_MAX_WORKERS once at login and exits.
# persistence-allowed: docs/adr/0031-an-opt-in-macos-launchagent-for-check-prerequisites-limits.md
$limitsAgentLabel = 'com.gravionlabs.check-prerequisites.limits'

function Get-LimitsAgentFile {
    return Join-Path $env:HOME "Library/LaunchAgents/$limitsAgentLabel.plist"
}

function Get-LimitsAgentText {
    param([string]$Name, [string]$Value)

    return @(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
        '<plist version="1.0">'
        '<dict>'
        '  <key>Label</key>'
        "  <string>$limitsAgentLabel</string>"
        '  <key>ProgramArguments</key>'
        '  <array>'
        '    <string>/bin/launchctl</string>'
        '    <string>setenv</string>'
        "    <string>$Name</string>"
        "    <string>$Value</string>"
        '  </array>'
        '  <key>RunAtLoad</key>'
        '  <true/>'
        '</dict>'
        '</plist>'
        ''
    ) -join "`n"
}

# the value the installed agent sets; $null without an agent, 'other content' when the plist is not the one of this script
function Get-LimitsAgentValue {
    param([string]$Name)

    $file = Get-LimitsAgentFile
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    $text = [IO.File]::ReadAllText($file)
    $m = [regex]::Match($text, "<string>$([regex]::Escape($Name))</string>\s*<string>(\d+)</string>")
    if ($m.Success -and $text -ceq (Get-LimitsAgentText $Name $m.Groups[1].Value)) { return $m.Groups[1].Value }
    return 'other content'
}

# undoes -Limits -Persist; returns the number of failed steps
function Remove-LimitsAgent {
    param([string]$Name)

    $failed = 0
    $file = Get-LimitsAgentFile
    try {
        if (Test-Path -LiteralPath $file) {
            Remove-Item -LiteralPath $file -Force -ErrorAction Stop
            Write-Host "  ✓ Deleted $file" -ForegroundColor Green
        } else {
            Write-Host "  ✓ No LaunchAgent at $file" -ForegroundColor Green
        }
    } catch {
        Write-Host "  ✗ Deleting $file failed: $_" -ForegroundColor Red
        $failed++
    }

    # bootout also fails for an agent that is not loaded (written since the last login): only one that stays loaded is a failure
    $service = "gui/$("$(& id -u)".Trim())/$limitsAgentLabel"
    $null = & launchctl bootout $service 2>&1
    $bootout = $LASTEXITCODE
    $stillLoaded = $false
    if ($bootout -ne 0) {
        $null = & launchctl print $service 2>&1
        $stillLoaded = $LASTEXITCODE -eq 0
    }
    if ($stillLoaded) {
        Write-Host "  ✗ launchctl bootout $service exited $bootout" -ForegroundColor Red
        $failed++
    } else {
        Write-Host "  ✓ $service is not loaded" -ForegroundColor Green
    }

    $null = & launchctl unsetenv $Name 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  ✗ launchctl unsetenv $Name exited $LASTEXITCODE" -ForegroundColor Red
        $failed++
    } else {
        Write-Host "  ✓ $Name is unset (running apps keep it until they restart)" -ForegroundColor Green
    }
    return $failed
}

# compares (with -Check) or writes (-Limits) the machine limits; returns the number of differing values (-Check) or failed writes
function Invoke-Limits {
    param([switch]$ReportOnly, [switch]$Persist, [switch]$Remove)

    Write-Host "`n=== Machine limits ===" -ForegroundColor Cyan
    $name = 'VITEST_MAX_WORKERS'
    if ($ReportOnly -and ($Persist -or $Remove)) {
        Write-Host "  ! -Check changes nothing: $($Persist ? '-Persist' : '-Remove') is ignored" -ForegroundColor Yellow
    } elseif ($Remove) {
        if ($OS_MacOS) { return Remove-LimitsAgent $name }
        Write-Host '  ! -Remove is ignored: it undoes -Persist, which exists on macOS only. Nothing was changed.' -ForegroundColor Yellow
        return 0
    } elseif ($Persist -and -not $OS_MacOS) {
        Write-Host '  ! -Persist is ignored: it is for macOS only, the value written here survives a reboot without it' -ForegroundColor Yellow
    }
    $machine = Get-MachineResources
    if ($machine.MemoryGB -le 0) {
        Write-Host "  ✗ The RAM of this machine could not be read; nothing is $($ReportOnly ? 'checked' : 'written')." -ForegroundColor Red
        return 1
    }
    $value = "$(Get-VitestMaxWorkers $machine.Cores $machine.MemoryGB)"
    Write-Host ("  {0} cores, {1:0.#} GB RAM → {2}={3} (max(1, min(floor(cores / 2), floor(GB / 7.5))))" -f $machine.Cores, $machine.MemoryGB, $name, $value)

    # each target: what it holds now, and how to write it
    $targets = @()
    if ($OS_Linux) {
        $envDir = Join-Path $env:HOME '.config/environment.d'
        $entry = Get-EnvironmentDEntry $envDir $name
        $file = $entry ? $entry.File : (Join-Path $envDir 'gravionlabs-limits.conf')
        $targets += [pscustomobject]@{
            Where = $file
            Current = $entry ? $entry.Value : $null
            Write = {
                if ($entry) {
                    $lines = @(Get-Content -LiteralPath $entry.File)
                    $lines[$entry.Line] = "$name=$value"
                } else {
                    $null = New-Item -ItemType Directory -Path $envDir -Force
                    $lines = @(if (Test-Path -LiteralPath $file) { Get-Content -LiteralPath $file }) + "$name=$value"
                }
                [IO.File]::WriteAllText($file, (($lines -join "`n") + "`n"))
            }.GetNewClosure()
        }
        $systemd = Get-SystemdUserValue $name
        if ($null -eq $systemd) {
            Write-Host "  ! systemctl --user not reachable: only $file applies, from the next login" -ForegroundColor Yellow
        } else {
            $targets += [pscustomobject]@{
                Where = 'systemctl --user environment'
                Current = $systemd
                Write = { & systemctl --user set-environment "$name=$value"; if ($LASTEXITCODE -ne 0) { throw "systemctl exited $LASTEXITCODE" } }.GetNewClosure()
            }
        }
    } elseif ($OS_MacOS) {
        $targets += [pscustomobject]@{
            Where = 'launchctl getenv'
            Current = "$(& launchctl getenv $name 2>$null)".Trim()
            Write = { & launchctl setenv $name $value; if ($LASTEXITCODE -ne 0) { throw "launchctl exited $LASTEXITCODE" } }.GetNewClosure()
        }
        # the LaunchAgent is written with -Persist only (ADR 0031); without it an existing one is reported, never changed
        $agentFile = Get-LimitsAgentFile
        $agentValue = Get-LimitsAgentValue $name
        if (($Persist -and -not $ReportOnly) -or ($ReportOnly -and $null -ne $agentValue)) {
            $agentText = Get-LimitsAgentText $name $value
            $targets += [pscustomobject]@{
                Where = "LaunchAgent $agentFile"
                Current = $agentValue
                Write = {
                    $null = New-Item -ItemType Directory -Path (Split-Path $agentFile) -Force
                    [IO.File]::WriteAllText($agentFile, $agentText)
                }.GetNewClosure()
            }
        }
        if ($Persist -and -not $ReportOnly) {
            Write-Host '  The LaunchAgent sets the value at each login; -Limits -Remove removes it'
        } elseif ($null -eq $agentValue) {
            Write-Host '  ! macOS: no LaunchAgent installed: launchctl setenv applies to the running login session only and does not survive a reboot. Run -Limits again after one, or keep the value with -Limits -Persist' -ForegroundColor Yellow
        } elseif ($agentValue -ne $value) {
            Write-Host "  ! The LaunchAgent is stale ($agentValue, should be $value): -Limits -Persist updates it, -Limits -Remove removes it" -ForegroundColor Yellow
        }
    } else {
        $targets += [pscustomobject]@{
            Where = 'user environment'
            Current = [Environment]::GetEnvironmentVariable($name, 'User')
            Write = { [Environment]::SetEnvironmentVariable($name, $value, 'User') }.GetNewClosure()
        }
    }

    # Cargo jobs and Gradle workers of the user files (text merge, other keys stay)
    $cargoJobs = Get-CargoJobs $machine.Cores
    Write-Host "  Cargo [build] jobs=$cargoJobs (max(2, floor(cores / 2))), org.gradle.workers.max=$value, org.gradle.daemon.idletimeout=$gradleIdleTimeout"
    $targets += @(Get-ToolLimitTargets $machine.Cores $value)

    $problems = 0
    foreach ($target in $targets) {
        $targetName = $target.Name ? $target.Name : $name
        $targetValue = $target.Name ? $target.Value : $value
        if ("$($target.Current)" -eq $targetValue) {
            Write-Host "  ✓ $targetName=$targetValue in $($target.Where)" -ForegroundColor Green
            continue
        }
        $now = $null -eq $target.Current -or $target.Current -eq '' ? 'not set' : $target.Current
        if ($ReportOnly) {
            Write-Host "  ✗ $targetName in $($target.Where): $now, should be $targetValue" -ForegroundColor Red
            $problems++
            continue
        }
        try {
            $null = & $target.Write
            Write-Host "  ✓ $targetName=$targetValue written to $($target.Where) (was $now)" -ForegroundColor Green
        } catch {
            Write-Host "  ✗ Writing $targetName to $($target.Where) failed: $_" -ForegroundColor Red
            $problems++
        }
    }

    $stale = @(Get-GuiProcessesWithoutValue $name $value)
    if ($stale) {
        Write-Host "  ! Running GUI processes without $name=$value (restart them or log in again): $($stale -join ', ')" -ForegroundColor Yellow
    } elseif ($OS_Windows) {
        Write-Host "  ! Apps started before the change do not see it: restart them." -ForegroundColor Yellow
    }
    return $problems
}

# ===== CORE Prerequisites =====
Write-Host "`n=== CORE Prerequisites ===" -ForegroundColor Cyan

# PowerShell
$psVersion = $PSVersionTable.PSVersion
if ($psVersion.Major -ge 7) {
    $results.core['PowerShell'] = "✓ $($psVersion.Major).$($psVersion.Minor).$($psVersion.Patch)"
    Write-Host "  ✓ PowerShell: $($psVersion.Major).$($psVersion.Minor).$($psVersion.Patch)" -ForegroundColor Green
} else {
    $results.core['PowerShell'] = "✗ $($psVersion.Major).$($psVersion.Minor) (need 7+)"
    Write-Host "  ✗ PowerShell: $($psVersion.Major).$($psVersion.Minor) (need 7+)" -ForegroundColor Red
    $results.missing += 'PowerShell'
}

# Git
if (Test-Tool 'git') {
    $gitVersion = git --version | Select-Object -First 1
    $results.core['Git'] = "✓ $gitVersion"
    Write-Host "  ✓ Git: $gitVersion" -ForegroundColor Green
} else {
    $results.core['Git'] = "✗ NOT FOUND"
    Write-Host "  ✗ Git: NOT FOUND" -ForegroundColor Red
    $results.missing += 'Git'
}

# ===== RUNTIME Prerequisites =====
Write-Host "`n=== RUNTIME Prerequisites ===" -ForegroundColor Cyan

# Node.js
if (Test-Tool 'node') {
    $nodeVersion = node --version
    # the version the project asks for: .nvmrc of the working directory or git toplevel, else the current LTS
    $nodeWanted = '26'
    $nodeSource = 'current LTS'
    $nodeTop = if (Test-Tool 'git') { git rev-parse --show-toplevel 2>$null | Select-Object -First 1 }
    foreach ($root in @((Get-Location).Path, $nodeTop)) {
        $nvmrc = if ($root) { Join-Path $root '.nvmrc' }
        if (-not $nvmrc -or -not (Test-Path -LiteralPath $nvmrc)) { continue }
        # an alias such as lts/* names no version: the default stays
        $pinned = [regex]::Match("$(Get-Content -LiteralPath $nvmrc -TotalCount 1)", '^\s*v?(\d+(\.\d+){0,2})\s*$')
        if ($pinned.Success) { $nodeWanted = $pinned.Groups[1].Value; $nodeSource = '.nvmrc' }
        break
    }
    $nodeNote = ''
    $nodeFound = [regex]::Match("$nodeVersion", '\d+\.\d+\.\d+')
    if ($nodeFound.Success) {
        $wantedParts = @($nodeWanted.Split('.') | ForEach-Object { [int]$_ })
        $foundParts = @($nodeFound.Value.Split('.') | ForEach-Object { [int]$_ })
        for ($i = 0; $i -lt $wantedParts.Count; $i++) {
            if ($foundParts[$i] -gt $wantedParts[$i]) { break }
            if ($foundParts[$i] -lt $wantedParts[$i]) {
                $nodeNote = " (older than $nodeWanted from $($nodeSource): nvm install $nodeWanted && nvm use $nodeWanted)"
                break
            }
        }
    }
    $mark = $nodeNote ? '!' : '✓'
    $results.runtime['Node.js'] = "$mark $nodeVersion$nodeNote"
    Write-Host "  $mark Node.js: $nodeVersion$nodeNote" -ForegroundColor ($nodeNote ? 'Yellow' : 'Green')
} else {
    $results.runtime['Node.js'] = "✗ NOT FOUND"
    Write-Host "  ✗ Node.js: NOT FOUND" -ForegroundColor Red
    $results.missing += 'Node.js'
}

# npm
if (Test-Tool 'npm') {
    $npmVersion = npm --version
    $results.runtime['npm'] = "✓ v$npmVersion"
    Write-Host "  ✓ npm: v$npmVersion" -ForegroundColor Green
} else {
    $results.runtime['npm'] = "✗ NOT FOUND"
    Write-Host "  ✗ npm: NOT FOUND" -ForegroundColor Red
    $results.missing += 'npm'
}

# ===== gh: never required, 2.94+ recommended (short forms for sub-issues and blockers) =====
$ghRecommended = [version]'2.94.0'
$ghFound = Test-Tool 'gh'
if ($ghFound) {
    $ghLine = Get-ToolVersion 'gh'
    $ghMatch = [regex]::Match("$ghLine", '\d+\.\d+(\.\d+)?')
    $ghNote = ''
    if ($ghMatch.Success -and [version]$ghMatch.Value -lt $ghRecommended) {
        $ghNote = ' (2.94+ recommended, not required: the github-issue short forms need it, the REST calls work without)'
    }
    $results.runtime['gh'] = "✓ $ghLine$ghNote"
    Write-Host "  ✓ gh: $ghLine$ghNote" -ForegroundColor Green
}

# ===== ast-grep: required where sgconfig.yml exists =====
$astGrepRequired = $false
$repoRoot = $null
if (Test-Tool 'git') {
    $repoRoot = (git rev-parse --show-toplevel 2>$null | Select-Object -First 1)
}
foreach ($root in @($repoRoot, (Get-Location).Path)) {
    if ($root -and (Test-Path -LiteralPath (Join-Path $root 'sgconfig.yml'))) { $astGrepRequired = $true; break }
}
if ($astGrepRequired) {
    if (Test-Tool 'ast-grep') {
        $results.runtime['ast-grep'] = "✓ $(Get-ToolVersion 'ast-grep')"
        Write-Host "  ✓ ast-grep (sgconfig.yml found): $(Get-ToolVersion 'ast-grep')" -ForegroundColor Green
    } else {
        $results.runtime['ast-grep'] = "✗ NOT FOUND"
        Write-Host "  ✗ ast-grep (required, sgconfig.yml found): NOT FOUND" -ForegroundColor Red
        $results.missing += 'ast-grep'
    }
}

# ===== actionlint, zizmor, shellcheck: required where .github/workflows/ exists =====
# one pinned actionlint version: the Linux install and its hint name it; same as ACTIONLINT_VERSION of .github/workflows/ci.yml
$actionlintVersion = '1.7.12'
$workflowTools = @('actionlint', 'zizmor', 'shellcheck')
$workflowsPresent = $false
foreach ($root in @($repoRoot, (Get-Location).Path)) {
    if ($root -and (Test-Path -LiteralPath (Join-Path $root '.github/workflows') -PathType Container)) { $workflowsPresent = $true; break }
}
if ($workflowsPresent) {
    foreach ($tool in $workflowTools) {
        if (Test-Tool $tool) {
            $results.runtime[$tool] = "✓ $(Get-ToolVersion $tool)"
            Write-Host "  ✓ $tool (.github/workflows found): $(Get-ToolVersion $tool)" -ForegroundColor Green
        } else {
            $results.runtime[$tool] = "✗ NOT FOUND"
            Write-Host "  ✗ $tool (required, .github/workflows found): NOT FOUND" -ForegroundColor Red
            $results.missing += $tool
        }
    }
}

# ===== gitleaks: required where .gitleaks.toml exists =====
$gitleaksRequired = $false
foreach ($root in @($repoRoot, (Get-Location).Path)) {
    if ($root -and (Test-Path -LiteralPath (Join-Path $root '.gitleaks.toml') -PathType Leaf)) { $gitleaksRequired = $true; break }
}
if ($gitleaksRequired) {
    if (Test-Tool 'gitleaks') {
        $results.runtime['gitleaks'] = "✓ $(Get-ToolVersion 'gitleaks' @('version'))"
        Write-Host "  ✓ gitleaks (.gitleaks.toml found): $(Get-ToolVersion 'gitleaks' @('version'))" -ForegroundColor Green
    } else {
        $results.runtime['gitleaks'] = "✗ NOT FOUND"
        Write-Host "  ✗ gitleaks (required, .gitleaks.toml found): NOT FOUND" -ForegroundColor Red
        $results.missing += 'gitleaks'
    }
}

# ===== Android toolchain: required for an Android project =====
# src-tauri/gen/android (Tauri, then NDK and Rust targets too) or a build.gradle(.kts) up to depth 3 applying an Android plugin
$androidRustTargets = @('aarch64-linux-android', 'armv7-linux-androideabi', 'i686-linux-android', 'x86_64-linux-android')

# what -AutoInstall installs: platforms;android-<api> when the project names no compileSdk, build-tools, NDK
$androidApiLevel = '36'
$androidBuildTools = '36.0.0'
$androidNdkVersion = '27.2.12479018'
# cmdline-tools;latest of https://dl.google.com/android/repository/repository2-3.xml; SHA-256 of the downloaded zips (their SHA-1 matched the XML)
$androidCmdlineToolsRevision = '17093898'
$androidCmdlineToolsSha256 = @{
    linux = 'c71a5ad028f8cd0ed744b0876beb0007f93d082a7ba3e215685bb2b6420da9d3'
    win   = '38b020bc7228564ced7ca5657410569f2528e1a64d4987d9a3eb5ca19c2fdf4a'
}

# the first build.gradle(.kts) up to depth 3 that applies an Android plugin, else nothing
function Find-AndroidGradleFile {
    param([string]$Directory, [int]$Depth = 1)

    $pluginPattern = 'com\.android\.(application|library)(?![\w.-])|alias\(\s*libs\.plugins\.android\.?([Aa]pplication|[Ll]ibrary)\s*\)'
    foreach ($file in @(Get-ChildItem -LiteralPath $Directory -File -ErrorAction SilentlyContinue | Where-Object Name -In 'build.gradle', 'build.gradle.kts')) {
        foreach ($line in @(Get-Content -LiteralPath $file.FullName)) {
            # comments and `apply false` (a version declaration in the root build file) apply nothing
            $code = $line -replace '//.*$', ''
            if ($code -match $pluginPattern -and $code -notmatch '\bapply\s*\(?\s*false\b') { return $file.FullName }
        }
    }
    if ($Depth -ge 3) { return }
    foreach ($child in @(Get-ChildItem -LiteralPath $Directory -Directory -ErrorAction SilentlyContinue | Where-Object Name -NE 'node_modules')) {
        $found = Find-AndroidGradleFile $child.FullName ($Depth + 1)
        if ($found) { return $found }
    }
}

# the major version of `java` on PATH (0 without one) and its version line; it prints to stderr, and `1.8` means 8
function Get-JavaVersion {
    $lines = @(if (Test-Tool 'java') { & java -version 2>&1 | ForEach-Object { "$_" } })
    $line = $lines | Where-Object { $_ -match 'version "' } | Select-Object -First 1
    $major = 0
    if ($line -match 'version "(1\.)?(\d+)') { $major = [int]$Matches[2] }
    return [pscustomobject]@{ Major = $major; Line = $line }
}

# NDK_HOME, else the newest <sdk>/ndk/<version>; nothing when that folder does not exist
function Get-AndroidNdk {
    param([string]$SdkPath)

    $ndk = $env:NDK_HOME
    if (-not $ndk) {
        $ndkVersion = Get-VersionedDirectory (Join-Path $SdkPath 'ndk') | Select-Object -Last 1
        if ($ndkVersion) { $ndk = Join-Path $SdkPath "ndk/$ndkVersion" }
    }
    if ($ndk -and (Test-Path -LiteralPath $ndk -PathType Container)) { return $ndk }
}

# names of the subdirectories, newest version last
function Get-VersionedDirectory {
    param([string]$Directory, [string]$Filter = '*')

    Get-ChildItem -LiteralPath $Directory -Directory -Filter $Filter -ErrorAction SilentlyContinue |
        Sort-Object { $v = [version]'0.0'; $null = [version]::TryParse(($_.Name -replace '^\D+' -replace '-.*$' -replace '^(\d+)$', '$1.0'), [ref]$v); $v } |
        ForEach-Object Name
}

# the SDK path and the parts it lacks
function Get-AndroidSdk {
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT }
        elseif ($OS_Windows) { Join-Path "$env:LOCALAPPDATA" 'Android\Sdk' }
        elseif ($OS_MacOS) { Join-Path "$env:HOME" 'Library/Android/sdk' }
        else { Join-Path "$env:HOME" 'Android/Sdk' }

    $sdkManager = $OS_Windows ? 'cmdline-tools/latest/bin/sdkmanager.bat' : 'cmdline-tools/latest/bin/sdkmanager'
    $platforms = @(Get-VersionedDirectory (Join-Path $sdk 'platforms') 'android-*')
    $buildTools = @(Get-VersionedDirectory (Join-Path $sdk 'build-tools'))
    $missing = @()
    if (-not (Test-Path -LiteralPath (Join-Path $sdk $sdkManager) -PathType Leaf)) { $missing += $sdkManager }
    if (-not (Test-Path -LiteralPath (Join-Path $sdk 'platform-tools') -PathType Container)) { $missing += 'platform-tools' }
    if (-not $platforms) { $missing += 'platforms/android-*' }
    if (-not $buildTools) { $missing += 'build-tools/*' }

    return [pscustomobject]@{ Path = $sdk; Missing = $missing; Platforms = $platforms; BuildTools = $buildTools }
}

$tauriAndroid = $false
$androidProject = $false
# the build file that names compileSdk: app/build.gradle(.kts) of src-tauri/gen/android, else the one that applies the plugin
$androidGradleFile = $null
foreach ($root in @($repoRoot, (Get-Location).Path)) {
    if (-not $root) { continue }
    $tauriDir = Join-Path $root 'src-tauri/gen/android'
    if (Test-Path -LiteralPath $tauriDir -PathType Container) {
        $tauriAndroid = $true
        $androidProject = $true
        $androidGradleFile = @('app/build.gradle.kts', 'app/build.gradle') | ForEach-Object { Join-Path $tauriDir $_ } |
            Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
        break
    }
    if (-not $androidProject) {
        $androidGradleFile = Find-AndroidGradleFile $root
        if ($androidGradleFile) { $androidProject = $true }
    }
}

# what the summary says about a missing entry instead of NOT FOUND
$missingNotes = @{}

if ($androidProject) {
    $java = Get-JavaVersion
    $javaLine = $java.Line
    $javaMajor = $java.Major
    $javaHome = "JAVA_HOME: $($env:JAVA_HOME ? $env:JAVA_HOME : 'not set')"
    if ($javaMajor -ge 17) {
        $results.runtime['JDK'] = "✓ $javaLine"
        Write-Host "  ✓ JDK (Android project): $javaLine ($javaHome)" -ForegroundColor Green
    } else {
        $javaState = $javaMajor ? "too old, need 17+: $javaLine" : 'NOT FOUND'
        if ($javaMajor) { $missingNotes['JDK'] = $javaState }
        $results.runtime['JDK'] = "✗ $javaState"
        Write-Host "  ✗ JDK (required, Android project): $javaState ($javaHome)" -ForegroundColor Red
        $results.missing += 'JDK'
    }

    $androidSdk = Get-AndroidSdk
    if (-not $androidSdk.Missing) {
        $sdkFound = "$($androidSdk.Path) ($($androidSdk.Platforms[-1]), build-tools $($androidSdk.BuildTools[-1]))"
        $results.runtime['Android SDK'] = "✓ $sdkFound"
        Write-Host "  ✓ Android SDK (Android project): $sdkFound" -ForegroundColor Green
    } else {
        $sdkState = "missing $($androidSdk.Missing -join ', ') in $($androidSdk.Path)"
        $missingNotes['Android SDK'] = $sdkState
        $results.runtime['Android SDK'] = "✗ $sdkState"
        Write-Host "  ✗ Android SDK (required, Android project): $sdkState" -ForegroundColor Red
        $results.missing += 'Android SDK'
    }
}

# Tauri builds Rust for Android
if ($tauriAndroid) {
    $ndk = Get-AndroidNdk $androidSdk.Path
    if ($ndk) {
        # source.properties names the revision; NDK_HOME may point at a folder with any name
        $ndkProperties = Join-Path $ndk 'source.properties'
        $ndkRevision = if (Test-Path -LiteralPath $ndkProperties) { [regex]::Match((Get-Content -LiteralPath $ndkProperties -Raw), 'Pkg\.Revision\s*=\s*(\S+)').Groups[1].Value }
        if (-not $ndkRevision) { $ndkRevision = Split-Path $ndk -Leaf }
        $results.runtime['Android NDK'] = "✓ $ndkRevision"
        Write-Host "  ✓ Android NDK (src-tauri/gen/android found): $ndkRevision ($ndk)" -ForegroundColor Green
    } else {
        $results.runtime['Android NDK'] = "✗ NOT FOUND"
        Write-Host "  ✗ Android NDK (required, src-tauri/gen/android found): NOT FOUND" -ForegroundColor Red
        $results.missing += 'Android NDK'
    }

    $installedTargets = @(if (Test-Tool 'rustup') { & rustup target list --installed 2>$null | ForEach-Object { "$_".Trim() } })
    foreach ($target in $androidRustTargets) {
        if ($installedTargets -contains $target) {
            $results.runtime[$target] = '✓ installed'
            Write-Host "  ✓ Rust target (src-tauri/gen/android found): $target" -ForegroundColor Green
        } else {
            $results.runtime[$target] = "✗ NOT FOUND"
            Write-Host "  ✗ Rust target (required, src-tauri/gen/android found): $target NOT FOUND, run: rustup target add $target" -ForegroundColor Red
            $results.missing += $target
        }
    }
}

# the API level of compileSdk in the project's app build file, else the script constant
function Get-AndroidApiLevel {
    if ($androidGradleFile) {
        $found = [regex]::Match((Get-Content -LiteralPath $androidGradleFile -Raw), '(?m)^\s*compileSdk(?:Version)?\s*(?:=\s*|\s+)(\d+)\b')
        if ($found.Success) { return $found.Groups[1].Value }
    }
    return $androidApiLevel
}

# true when the path is the git toplevel or below it: the SDK never goes into the repository
function Test-InRepository {
    param([string]$Path)

    if (-not $repoRoot) { return $false }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('/', '\')
    $root = [IO.Path]::GetFullPath($repoRoot).TrimEnd('/', '\')
    $comparison = $OS_Linux ? [StringComparison]::Ordinal : [StringComparison]::OrdinalIgnoreCase
    return $full.Equals($root, $comparison) -or $full.StartsWith("$root$([IO.Path]::DirectorySeparatorChar)", $comparison) -or $full.StartsWith("$root/", $comparison)
}

# downloads the cmdline-tools zip, checks it against the pinned SHA-256 and unpacks it to <sdk>/cmdline-tools/latest;
# CHECK_PREREQUISITES_CMDLINE_TOOLS_ZIP replaces the download with a URL or a local zip (tests, a mirror), never the checksum
function Install-AndroidCmdlineTools {
    param([string]$SdkPath)

    $os = $OS_Windows ? 'win' : 'linux'
    $zipName = "commandlinetools-$os-$($androidCmdlineToolsRevision)_latest.zip"
    $source = $env:CHECK_PREREQUISITES_CMDLINE_TOOLS_ZIP ? $env:CHECK_PREREQUISITES_CMDLINE_TOOLS_ZIP : "https://dl.google.com/android/repository/$zipName"
    $work = Join-Path ([IO.Path]::GetTempPath()) "android-cmdline-tools-$([guid]::NewGuid().ToString('N'))"
    $null = New-Item -ItemType Directory -Path $work
    try {
        Write-Host "  → Downloading $source (about 170 MB)..." -ForegroundColor Yellow
        $zip = Join-Path $work $zipName
        if (Test-Path -LiteralPath $source -PathType Leaf) { Copy-Item -LiteralPath $source -Destination $zip }
        else { Invoke-WebRequest -Uri $source -OutFile $zip -ErrorAction Stop }

        $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($hash -ne $androidCmdlineToolsSha256[$os]) {
            Write-Host "    ✗ Checksum mismatch of $($zipName): expected $($androidCmdlineToolsSha256[$os]), got $hash. The Android SDK is not installed, $SdkPath is unchanged." -ForegroundColor Red
            return $false
        }

        # ZipFile keeps the executable bit of bin/sdkmanager on Linux, Expand-Archive does not
        $unpacked = Join-Path $work 'unpacked'
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $unpacked)
        $target = Join-Path $SdkPath 'cmdline-tools/latest'
        $null = New-Item -ItemType Directory -Path $target -Force
        Copy-Item -Path (Join-Path $unpacked 'cmdline-tools/*') -Destination $target -Recurse -Force
        Write-Host "    ✓ cmdline-tools $androidCmdlineToolsRevision unpacked to $target" -ForegroundColor Green
        return $true
    } catch {
        Write-Host "    ✗ Installing the cmdline-tools failed: $_" -ForegroundColor Red
        return $false
    } finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# installs the missing Android parts (JDK, SDK, NDK, Rust targets) one step after the other; each step is checked again,
# a failed one is reported; prints the profile lines, never edits a profile
function Install-AndroidToolchain {
    param([string[]]$Missing)

    if ($Missing -contains 'JDK') {
        Write-Host "  → Attempting to install JDK 17..." -ForegroundColor Yellow
        try {
            if ($OS_Windows) { & winget install -e --id Microsoft.OpenJDK.17 --silent }
            elseif ($OS_MacOS) { & brew install --cask temurin@17 }
            elseif (Test-Tool 'apt-get') { & sudo apt-get install -y openjdk-17-jdk }
            else { & sudo dnf install -y java-17-openjdk-devel }
        } catch {
            Write-Host "    ✗ Installation failed: $_" -ForegroundColor Red
        }
        $java = Get-JavaVersion
        if ($java.Major -ge 17) { Write-Host "    ✓ JDK: $($java.Line)" -ForegroundColor Green }
        else { Write-Host "    ✗ JDK 17 still not found on PATH (a new shell may be needed)" -ForegroundColor Red }
    }

    $sdk = Get-AndroidSdk
    $sdkPath = $sdk.Path
    $ndkMissing = $Missing -contains 'Android NDK'
    $sdkReady = -not ($Missing -contains 'Android SDK' -or $ndkMissing)
    if (-not $sdkReady -and (Test-InRepository $sdkPath)) {
        Write-Host "    ✗ The Android SDK folder $sdkPath is inside the repository; set ANDROID_HOME to a folder outside it." -ForegroundColor Red
    } elseif (-not $sdkReady) {
        Write-Host "  → Attempting to install the Android SDK into $sdkPath (several GB)..." -ForegroundColor Yellow
        $sdkManagerPath = $OS_Windows ? 'cmdline-tools/latest/bin/sdkmanager.bat' : 'cmdline-tools/latest/bin/sdkmanager'
        $sdkManager = Join-Path $sdkPath $sdkManagerPath
        $packages = @()
        if (-not (Test-Path -LiteralPath $sdkManager -PathType Leaf)) {
            if ($OS_MacOS) {
                # the cask's sdkmanager installs the SDK's own cmdline-tools;latest
                & brew install --cask android-commandlinetools
                $sdkManager = (Get-Command sdkmanager -ErrorAction SilentlyContinue).Source
                $packages += 'cmdline-tools;latest'
            } elseif (-not (Install-AndroidCmdlineTools $sdkPath)) {
                $sdkManager = $null
            }
        }
        if (-not $sdkManager -or -not (Test-Path -LiteralPath $sdkManager -PathType Leaf)) {
            Write-Host "    ✗ sdkmanager not found; the Android SDK is not installed." -ForegroundColor Red
        } else {
            if ($sdk.Missing -contains 'platform-tools') { $packages += 'platform-tools' }
            if ($sdk.Missing -contains 'platforms/android-*') { $packages += "platforms;android-$(Get-AndroidApiLevel)" }
            if ($sdk.Missing -contains 'build-tools/*') { $packages += "build-tools;$androidBuildTools" }
            if ($ndkMissing) { $packages += "ndk;$androidNdkVersion" }

            Write-Host "  → Accepting the Android SDK licenses..." -ForegroundColor Yellow
            @('y') * 50 | & $sdkManager "--sdk_root=$sdkPath" --licenses | Out-Host
            if ($packages) {
                Write-Host "  → sdkmanager $($packages -join ' ')" -ForegroundColor Yellow
                & $sdkManager "--sdk_root=$sdkPath" @packages | Out-Host
            }

            $after = Get-AndroidSdk
            $ndkInstalled = Join-Path $sdkPath "ndk/$androidNdkVersion"
            if ($after.Missing) {
                Write-Host "    ✗ Android SDK still lacks $($after.Missing -join ', ') in $sdkPath" -ForegroundColor Red
            } elseif ($ndkMissing -and -not (Test-Path -LiteralPath $ndkInstalled -PathType Container)) {
                Write-Host "    ✗ Android NDK $androidNdkVersion still missing in $sdkPath" -ForegroundColor Red
            } else {
                Write-Host "    ✓ Android SDK: $sdkPath" -ForegroundColor Green
                $sdkReady = $true
            }
        }
    }

    $targets = @($androidRustTargets | Where-Object { $Missing -contains $_ })
    if ($targets) {
        Write-Host "  → rustup target add $($targets -join ' ')" -ForegroundColor Yellow
        if (Test-Tool 'rustup') {
            & rustup target add @targets | Out-Host
            $installed = @(& rustup target list --installed 2>$null | ForEach-Object { "$_".Trim() })
            $still = @($targets | Where-Object { $installed -notcontains $_ })
            if ($still) { Write-Host "    ✗ Rust targets still missing: $($still -join ', ')" -ForegroundColor Red }
            else { Write-Host "    ✓ Rust targets: $($targets -join ', ')" -ForegroundColor Green }
        } else {
            Write-Host "    ✗ rustup not found; install Rust from https://rustup.rs" -ForegroundColor Red
        }
    }

    # the lines for the shell profile, from what is installed now
    $lines = [ordered]@{}
    if ($sdkReady) {
        $lines['ANDROID_HOME'] = $sdkPath
        if ($tauriAndroid) {
            $ndkInstalled = Join-Path $sdkPath "ndk/$androidNdkVersion"
            $ndkPath = (Test-Path -LiteralPath $ndkInstalled -PathType Container) ? $ndkInstalled : (Get-AndroidNdk $sdkPath)
            if ($ndkPath) { $lines['NDK_HOME'] = $ndkPath }
        }
    }
    $javaCommand = Get-Command java -ErrorAction SilentlyContinue
    if ($javaCommand -and (Get-JavaVersion).Major -ge 17) {
        $javaBinary = $javaCommand.Source
        if (-not $OS_Windows) {
            $resolved = [IO.File]::ResolveLinkTarget($javaBinary, $true)
            if ($resolved) { $javaBinary = $resolved.FullName }
        }
        $lines['JAVA_HOME'] = $OS_MacOS ? '$(/usr/libexec/java_home -v 17)' : (Split-Path (Split-Path $javaBinary -Parent) -Parent)
    }
    if ($lines.Count) {
        Write-Host "`n  Add these lines to your shell profile (this script never edits it):" -ForegroundColor Cyan
        foreach ($name in $lines.Keys) {
            if ($OS_Windows) { Write-Host "    setx $name `"$($lines[$name])`"" }
            else { Write-Host "    export $name=`"$($lines[$name])`"" }
        }
    }
}

# ===== OPTIONAL Prerequisites =====
if ($Full) {
    Write-Host "`n=== OPTIONAL Prerequisites ===" -ForegroundColor Cyan
    
    $optionalTools = @(
        'gh',
        'curl',
        'jq',
        'yq',
        'ast-grep',
        'gitleaks',
        'python',
        'pinax'
    )
    $optionalHints = @{
        'pinax' = 'a release archive of https://github.com/GravionLabs/pinax/releases/latest, or cargo install --git https://github.com/GravionLabs/pinax --locked pinax-cli'
    }

    foreach ($tool in $optionalTools) {
        if ($astGrepRequired -and $tool -eq 'ast-grep') { continue }
        if ($gitleaksRequired -and $tool -eq 'gitleaks') { continue }
        if ($ghFound -and $tool -eq 'gh') { continue }
        if (Test-Tool $tool) {
            $version = if ($tool -eq 'gitleaks') { Get-ToolVersion $tool @('version') } else { Get-ToolVersion $tool }
            $results.optional[$tool] = "✓ $version"
            Write-Host "  ✓ $tool : $version" -ForegroundColor Green
        } else {
            $results.optional[$tool] = "✗ NOT FOUND"
            Write-Host "  ✗ $tool : NOT FOUND" -ForegroundColor Gray
            if ($optionalHints[$tool]) { Write-Host "    → Install: $($optionalHints[$tool])" -ForegroundColor Gray }
        }
    }
}

# ===== Machine limits: opt-in =====
$limitProblems = ($Limits -or $Check) ? (Invoke-Limits -ReportOnly:$Check -Persist:$Persist -Remove:$Remove) : 0

# ===== Summary =====
Write-Host "`n=== Summary ===" -ForegroundColor Cyan

if ($limitProblems) {
    $agentHint = $OS_MacOS ? ', a stale LaunchAgent with -Limits -Persist' : ''
    $limitNote = $Check ? "differ (run with -Limits to write them$agentHint)" : $Remove ? 'could not be removed' : 'could not be written'
    Write-Host "✗ $limitProblems machine limit value(s) $limitNote" -ForegroundColor Red
}

if ($results.missing.Count -eq 0) {
    Write-Host "✓ All required prerequisites are installed!" -ForegroundColor Green
    exit ($limitProblems ? 1 : 0)
} else {
    $installHints = @{
        'PowerShell' = @{ windows = 'winget install Microsoft.PowerShell'; macos = 'brew install powershell'; linux = 'sudo apt-get install powershell' }
        'Git'        = @{ windows = 'winget install Git.Git';              macos = 'brew install git';        linux = 'sudo apt-get install git' }
        'Node.js'    = @{ windows = 'winget install OpenJS.NodeJS';        macos = 'brew install node';       linux = 'sudo apt-get install nodejs' }
        'npm'        = @{ windows = 'included with Node.js';               macos = 'brew install node';       linux = 'sudo apt-get install npm' }
        'ast-grep'   = @{ windows = 'winget install ast-grep.ast-grep';    macos = 'brew install ast-grep';   linux = 'npm install -g @ast-grep/cli' }
        'actionlint' = @{ windows = 'winget install rhysd.actionlint';     macos = 'brew install actionlint'; linux = "go install github.com/rhysd/actionlint/cmd/actionlint@v$actionlintVersion" }
        'zizmor'     = @{ windows = 'pipx install zizmor';                 macos = 'brew install zizmor';     linux = 'pipx install zizmor' }
        'shellcheck' = @{ windows = 'winget install koalaman.shellcheck';  macos = 'brew install shellcheck'; linux = 'sudo apt-get install shellcheck' }
        'gitleaks'   = @{ windows = 'winget install Gitleaks.Gitleaks';    macos = 'brew install gitleaks';   linux = 'download a release from https://github.com/gitleaks/gitleaks/releases and put gitleaks on PATH' }
        'JDK'        = @{ windows = 'winget install Microsoft.OpenJDK.17'; macos = 'brew install --cask temurin@17'; linux = 'sudo apt-get install openjdk-17-jdk (or sudo dnf install java-17-openjdk-devel)' }
        'Android NDK' = @{ windows = "sdkmanager `"ndk;$androidNdkVersion`""; macos = "sdkmanager `"ndk;$androidNdkVersion`""; linux = "sdkmanager `"ndk;$androidNdkVersion`"" }
    }
    $sdkPackages = "`"platform-tools`" `"platforms;android-$(Get-AndroidApiLevel)`" `"build-tools;$androidBuildTools`""
    $installHints['Android SDK'] = @{
        windows = "unpack the command line tools from https://developer.android.com/studio#command-tools into <sdk>\cmdline-tools\latest, then sdkmanager $sdkPackages"
        macos   = "brew install --cask android-commandlinetools, then sdkmanager `"cmdline-tools;latest`" $sdkPackages"
        linux   = "unpack the command line tools from https://developer.android.com/studio#command-tools into <sdk>/cmdline-tools/latest, then sdkmanager $sdkPackages"
    }
    foreach ($target in $androidRustTargets) {
        $command = "rustup target add $target"
        $installHints[$target] = @{ windows = $command; macos = $command; linux = $command }
    }

    $installers = @{
        'PowerShell' = @{ winget = 'Microsoft.PowerShell'; brew = 'powershell'; apt = 'powershell'; dnf = 'powershell' }
        'Git'        = @{ winget = 'Git.Git';              brew = 'git';        apt = 'git';        dnf = 'git' }
        'Node.js'    = @{ winget = 'OpenJS.NodeJS';        brew = 'node';       apt = 'nodejs';     dnf = 'nodejs' }
        'npm'        = @{ winget = 'OpenJS.NodeJS';        brew = 'node';       apt = 'npm';        dnf = 'npm' }
        'ast-grep'   = @{ winget = 'ast-grep.ast-grep';    brew = 'ast-grep';   npm = '@ast-grep/cli' }
        'actionlint' = @{ winget = 'rhysd.actionlint';     brew = 'actionlint'; go = "github.com/rhysd/actionlint/cmd/actionlint@v$actionlintVersion" }
        'zizmor'     = @{ winget = 'zizmor.zizmor';        brew = 'zizmor';     pipx = 'zizmor' }
        'shellcheck' = @{ winget = 'koalaman.shellcheck';  brew = 'shellcheck'; apt = 'shellcheck'; dnf = 'ShellCheck' }
        'gitleaks'   = @{ winget = 'Gitleaks.Gitleaks';    brew = 'gitleaks' }
    }

    Write-Host "✗ Missing Prerequisites" -ForegroundColor Red
    Write-Host ""
    foreach ($tool in $results.missing) {
        $hints = $installHints[$tool]
        Write-Host "  • $tool : $($missingNotes[$tool] ?? 'NOT FOUND')" -ForegroundColor Red
        if ($hints) {
            Write-Host "    → Windows: $($hints.windows)" -ForegroundColor Yellow
            Write-Host "    → macOS:   $($hints.macos)" -ForegroundColor Yellow
            Write-Host "    → Linux:   $($hints.linux)" -ForegroundColor Yellow
        }
        Write-Host ""
    }

    Write-Host "Run with -AutoInstall flag to attempt automatic installation." -ForegroundColor Yellow
    Write-Host "See site/prerequisites.md for detailed instructions." -ForegroundColor Yellow

    if ($AutoInstall) {
        Write-Host "`n  Attempting auto-install..." -ForegroundColor Yellow
        # the Android parts are a sequence (JDK, SDK with licenses, NDK, Rust targets), not one command per tool
        $androidParts = @('JDK', 'Android SDK', 'Android NDK') + $androidRustTargets
        foreach ($tool in $results.missing) {
            if ($androidParts -notcontains $tool) { Install-Tool $tool $installers }
        }
        $androidMissing = @($results.missing | Where-Object { $androidParts -contains $_ })
        if ($androidMissing) { Install-AndroidToolchain $androidMissing }
    }

    exit 1
}
