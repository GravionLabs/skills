---
name: dotnet-create-solution
description: 'Scaffold a .NET solution with src/test layout, Central Package Management, Directory.Build.props and .editorconfig for libraries or apps. Use when starting a .NET solution.'
disable-model-invocation: true
metadata:
  requires: project-setup
  opencode/autoinvoke: 'false'
---

Scaffold a new .NET solution with the standard project structure. Paths to `scripts/` and `templates/` are relative to this skill's directory.

## Steps

1. **Ask first:** solution name; **Library** (NuGet package, multi-target `net10.0;net9.0;net8.0`) or **Application** (single `net10.0`); project template (classlib / webapi / worker / console / grpc); additional NuGet packages
2. **Run the scaffold script:**

   ```powershell
   pwsh scripts/New-Solution.ps1 -SolutionName <Name> -ProjectType <template> -OutputType <library|app> [-UpdatePackages]
   ```

   It creates the solution with the matching CI workflow and runs `dotnet build`.

3. Add any additional packages to `Directory.Packages.props` and reference them without `Version` in the `.csproj`
4. Run `dotnet build` to verify

## Constraints

- The `wiki` job of the library workflow has `contents: write` and overwrites wiki pages with the same name as a file in `docs/`: name it in the report
- Workflows reference `GravionLabs/ci` at the major tag `@v<major>` (today `@v1`), never `@main` or a commit SHA

Report: summary, files created, verify command (`dotnet build`).
