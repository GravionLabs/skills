---
name: ng-create-project
description: 'Scaffold an Angular 22.3+ app or workspace with the pinned CLI (Vitest through ng test), strict TypeScript and oxlint/oxfmt. Use when starting a new Angular project.'
disable-model-invocation: true
metadata:
  requires: setup-oxc-husky
  opencode/autoinvoke: 'false'
---

Scaffold a new Angular 22.3+ project with a production-ready baseline. Paths to `scripts/` and `templates/` are relative to this skill's directory.

## Steps

1. Ask: project name, selector prefix (default `app`), type **app** or **workspace**, package manager npm or pnpm, whether to skip Vitest or the lint setup
2. Run the scaffold script:

   ```powershell
   pwsh scripts/New-AngularProject.ps1 -ProjectName <Name> [-SelectorPrefix app] [-ProjectType app|workspace] [-PackageManager npm|pnpm] [-SkipVitest] [-SkipLint] [-OutputDirectory .]
   ```

   It runs `ng new --style css --ssr false --ai-config none` (no `CLAUDE.md`, no `.mcp.json`; `-SkipVitest` adds `--skip-tests`), merges missing strict options into `tsconfig.json`, pins Node and pnpm, then runs the code-quality setup.

3. Verify: `ng build`, `ng test`
4. Next step: `AGENTS.md` with the skill `agents-md`

Report: summary, project path, verify commands.
