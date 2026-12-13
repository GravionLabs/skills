# Fallback without PowerShell

If `pwsh` is not available → infer the stack from this table (search recursively, depth 5) and build the same JSON by hand:

| Marker                                                                                                                                          | Result                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `angular.json`                                                                                                                                  | framework `angular`, language `ts`                                                |
| `package.json` + `tsconfig.json`                                                                                                                | language `ts`; `package.json` alone → `js`                                        |
| `pyproject.toml`, `requirements.txt`, `setup.py`                                                                                                | language `py`                                                                     |
| `*.csproj`, `*.sln`, `*.slnx`                                                                                                                   | language `dotnet`, package manager `dotnet`                                       |
| `Cargo.toml`                                                                                                                                    | language `rust` (skills `rust-test`, `rust-implementation`)                       |
| `go.mod`                                                                                                                                        | language `go` (skills `go-test`, `go-implementation`), package manager `go`       |
| `react`, `next`, `vue`, `svelte` in `dependencies`/`devDependencies` of any `package.json`                                                      | framework of the same name (several possible; language and skills stay `ts`/`js`) |
| `src-tauri/tauri.conf.json` or `.json5`                                                                                                         | framework `tauri` (next to `rust` and usually `ts`)                               |
| `Aspire.AppHost.Sdk` in a `*.csproj` or `#:sdk Aspire.AppHost.Sdk` in a `*.cs`                                                                  | framework `aspire` (next to `dotnet`)                                             |
| `docs/adr/NNNN-*.md`, `docs/specs/*.md`, and the `governance` key of `.agents/config.json` (absent → `configured` false, hint when files exist) | `governance` counts, `configured`, `hint`                                         |
| `packageManager` field in `package.json`, else lockfile (`pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`, `package-lock.json`, `uv.lock`)            | package manager                                                                   |
