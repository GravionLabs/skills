---
name: secret-scan
description: 'Scan a repository for committed secrets with gitleaks in the gate and in CI, with a reasoned allowlist. Use for "scan for secrets", "add gitleaks", "allowlist a finding".'
---

Agents copy tokens from logs, `.env` files and command output into code, tests and docs. Every repository scans for secrets with the `gitleaks` CLI in its gate and in CI. Paths are relative to this skill's directory.

## Setup

1. Copy `templates/.gitleaks.toml` to the repository root.
2. Copy `scripts/Invoke-SecretScan.ps1` and `scripts/check-allowlist.mts` (Node >= 22.18, no build) into the repository, to `scripts/secret-scan/`.
3. Wire both as `checks` entries of `.agents/config.json` with `fast: true`: `pwsh scripts/secret-scan/Invoke-SecretScan.ps1` and `node scripts/secret-scan/check-allowlist.mts`.
4. Copy `templates/secret-scan.yml` to `.github/workflows/`; update the gitleaks version and its hash together. Repositories on the shared `GravionLabs/ci` get the job there.

## Scan

```powershell
pwsh scripts/Invoke-SecretScan.ps1 [-Base <branch>]
```

## A finding

1. Real secret: rotate it first (revoke, issue a new one, remove it from the code), only then allowlist what stays in history. History is not rewritten for this.
2. Fake value: allowlist it with the reason.
3. To allowlist a finding, read `references/allowlist.md`. Inline `gitleaks:allow` is not used: it hides the exception from the review of the allowlist.
