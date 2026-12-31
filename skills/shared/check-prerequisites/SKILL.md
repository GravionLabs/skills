---
name: check-prerequisites
description: 'Check that the tools the GravionLabs skills need are installed, and install missing ones. Use when setting up an environment.'
---

Verify the environment for the GravionLabs skills. Paths to `scripts/` are relative to this skill's directory.

- Which tools it requires depends on the repository (`sgconfig.yml`, `.github/workflows/`, `.gitleaks.toml`, an Android project); `-Full` adds the optional ones. The help at the top of the script says which.
- `-AutoInstall` for Android downloads several GB, writes outside the repository and accepts the SDK licenses. It never edits a shell profile: it prints the lines, and the run still exits 1.
- `-Limits -Persist` (macOS: one LaunchAgent, ADR 0031) only when the user asks for it.

```powershell
pwsh scripts/Check-Prerequisites.ps1 [-Full] [-AutoInstall] [-Limits [-Persist | -Remove]] [-Check]
```
