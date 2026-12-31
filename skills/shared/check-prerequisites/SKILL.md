---
name: check-prerequisites
description: 'Check that the tools the GravionLabs skills need (pwsh 7+, Git, Node.js, npm; optionally gh, jq, yq, ast-grep, Python 3) are installed, and install missing ones. Use when setting up an environment.'
---

Verify the environment for the GravionLabs skills. Paths to `scripts/` are relative to this skill's directory.

- Which tools it requires depends on the repository (`sgconfig.yml`, `.github/workflows/`, `.gitleaks.toml`, an Android project); `-Full` adds the optional ones. The help at the top of the script says which.
- `-AutoInstall` for Android downloads several GB, writes outside the repository and accepts the SDK licenses. It never edits a shell profile: it prints the lines, and the run still exits 1.
- `-Limits` writes worker limits for Vitest, Cargo and Gradle into the home directory, so that parallel sessions do not exhaust the RAM. `-Limits -Persist` (macOS: one LaunchAgent, ADR 0031) only when the user asks for it; `-Limits -Remove` undoes it. `-Check` changes nothing and exits 1 when a value differs.

```powershell
pwsh scripts/Check-Prerequisites.ps1 [-Full] [-AutoInstall] [-Limits [-Persist | -Remove]] [-Check]
```

The script prints each tool with its version or ✗ and installation instructions per platform. `-AutoInstall` uses `winget` (Windows), `brew` (macOS) or `apt-get`/`dnf` (Linux).

## Gotchas

- Must run under PowerShell 7+ (`pwsh`), not `sh`
- `-AutoInstall` may need administrator rights on Windows and needs internet access
- Custom package managers are not supported; install those tools manually
