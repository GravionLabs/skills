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

   It creates the directory, copies the templates, patches `package.json`, installs dependencies and initializes git.

3. **CI:** copy `templates/.github/workflows/ci.yml` into the project. Pull requests run the `check` job (action `GravionLabs/ci/node/ci`: `build` and `test` scripts, read access, no secret); pushes to `main` run `build`, the reusable Node workflow that also publishes and releases with `NPM_TOKEN`, so a pull request never gets the token or write access. `run-lint: false` until a `lint` script exists; for a pnpm project set `package-manager: pnpm` in both jobs; if the project publishes, confirm the `NPM_TOKEN` secret is configured.
4. **Verify:**

   ```powershell
   npm run build   # tsc — no errors
   npm test        # vitest run — all tests pass
   ```

5. **Next steps:** set up linting and formatting with `setup-oxc-husky`; migrate to pnpm with `ts-pnpm-workflow`

## Constraints

- The reusable Node workflow does not read `.nvmrc`: keep its `node-version` in step with it
- Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`), never `@main` or a commit SHA

Report: summary, files created, verify commands.
