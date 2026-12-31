---
name: ts-create-project
description: 'Scaffold a TypeScript/Node.js project (library, CLI, app) with strict tsconfig, Vitest, ESM and CI. Use when asked to create a new TypeScript or Node.js project.'
disable-model-invocation: true
metadata:
  opencode/autoinvoke: 'false'
---

Scaffold a TypeScript/Node.js project with a production-ready baseline. Paths to `scripts/` and `templates/` are relative to this skill's directory.

## Steps

1. **Ask first:** project name; project type **app** / **library** / **cli**; package manager npm or pnpm
2. **Run the scaffold script:**

   ```powershell
   pwsh scripts/New-NodeProject.ps1 -ProjectName <Name> -ProjectType <app|library|cli> [-PackageManager npm]
   ```

3. **CI:** copy `templates/.github/workflows/ci.yml` into the project. For a pnpm project set `package-manager: pnpm` in both jobs; if the project publishes, confirm the `NPM_TOKEN` secret is configured.
4. **Verify:**

   ```powershell
   npm run build
   npm test
   ```

5. **Lint:** set up linting and formatting with `setup-oxc-husky` before the first pull request: the workflow runs the `lint` script, and the scaffold has none.
6. **Next steps:** migrate to pnpm with `ts-pnpm-workflow`

## Constraints

- The reusable Node workflow does not read `.nvmrc`: keep its `node-version` in step with it

Report: summary, files created, verify commands.
