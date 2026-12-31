---
name: ts-pnpm-workflow
description: 'Adopt pnpm as the package manager or migrate from npm (install, lockfile, scripts). Use when starting a Node project or migrating an npm project to pnpm.'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

## Prerequisites

A `package.json` at the project root.

## Steps

1. **pnpm missing**: Node.js 26 and later do not bundle corepack: `npm install -g corepack`, then `corepack enable pnpm`
2. **Switch**: delete `package-lock.json` and `node_modules/`, set `"packageManager": "pnpm@<version>"`, replace `npm run <x>` with `pnpm <x>` in the scripts and in CI. No `shamefully-hoist` unless a dependency breaks without it
3. **Release age** — in `pnpm-workspace.yaml` set `minimumReleaseAge: 10080` (minutes, 7 days: pnpm installs no package version younger than that; needs pnpm 10.16 or later). Exempt one package only for a security fix: `minimumReleaseAgeExclude: [<package>]` with the reason in a comment. Check with `pwsh scripts/Test-ReleaseAge.ps1` (`-Root <dir>` checks every child git repository)
4. **Install and verify** — `pnpm install`, then `pnpm build`; commit `pnpm-lock.yaml`

Report: summary, files changed, verify commands (`pnpm build`, `pnpm test`).
