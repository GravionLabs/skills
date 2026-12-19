# Prerequisites

Tools that the GravionLabs skills and their scripts depend on. Check your machine with the repo-local `check-prerequisites` skill:

```powershell
pwsh .github/skills/check-prerequisites/scripts/Check-Prerequisites.ps1          # core tools
pwsh .github/skills/check-prerequisites/scripts/Check-Prerequisites.ps1 -Full    # plus optional tools
pwsh .github/skills/check-prerequisites/scripts/Check-Prerequisites.ps1 -AutoInstall
```

`-AutoInstall` uses `winget` (Windows), `brew` (macOS) or `apt-get` / `dnf` (Linux).

## Core (every group)

| Tool                                                   | Version | Why                                                                                                                         |
| :----------------------------------------------------- | :------ | :-------------------------------------------------------------------------------------------------------------------------- |
| [PowerShell](https://github.com/PowerShell/PowerShell) | 7.4+    | All skill scripts are `pwsh` scripts. `detect-techstack` has a manual fallback, but scaffolding and report scripts need it. |
| [Git](https://git-scm.com/)                            | 2.40+   | Branching, commits, diffs in every workflow skill                                                                           |
| [Node.js](https://nodejs.org/)                         | 22+     | `npx skills` installs and updates the skills                                                                                |

Install PowerShell:

```powershell
winget install Microsoft.PowerShell        # Windows
brew install powershell/tap/powershell     # macOS
# Linux: https://learn.microsoft.com/powershell/scripting/install/install-linux
```

## Per group

| Group                     | Tools                                                                                                                                                                                     |
| :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github`, `delivery`      | [GitHub CLI](https://cli.github.com/) `gh` 2.40+, authenticated (`gh auth status`). `github-release` installs [git-cliff](https://git-cliff.org/) itself when the changelog is generated. |
| `ts`                      | Node.js 26 LTS, npm; pnpm 12 for `ts-pnpm-workflow` (the skill installs it)                                                                                                               |
| `ng`                      | Node.js 26 LTS, Angular CLI 21+ (`npm i -g @angular/cli`)                                                                                                                                 |
| `py`                      | Python 3.14, [uv](https://docs.astral.sh/uv/)                                                                                                                                             |
| `dotnet`                  | .NET SDK 10 (libraries multi-target `net10.0;net9.0;net8.0`)                                                                                                                              |
| `rust`                    | [Rust](https://rustup.rs/) through `rustup` (`cargo`, `clippy`, `rustfmt`)                                                                                                                |
| `go`                      | [Go](https://go.dev/dl/) matching the `go` directive of `go.mod`; [golangci-lint](https://golangci-lint.run/) when the project has a `.golangci.y*ml`                                     |
| `shared`, `skill-tooling` | PowerShell and Git only                                                                                                                                                                   |

Install the runtimes with your platform's package manager, for example:

```powershell
winget install OpenJS.NodeJS.LTS GitHub.cli Microsoft.DotNet.SDK.10 Python.Python.3.14 astral-sh.uv   # Windows
brew install node gh dotnet-sdk python@3.14 uv                                                        # macOS
```

## Android projects

Required when the repository (or the working directory) has `src-tauri/gen/android/`, or a `build.gradle(.kts)` up to depth 3 that applies `com.android.application` or `com.android.library`. `check-prerequisites` then fails on a missing tool; `-AutoInstall` does not install these.

| Tool                                                                                                          | Needed with              | Install                                                                                             |
| :------------------------------------------------------------------------------------------------------------ | :----------------------- | :-------------------------------------------------------------------------------------------------- |
| JDK 17+ (`java` on `PATH`)                                                                                    | every Android project    | `winget install EclipseAdoptium.Temurin.17.JDK`, `brew install --cask temurin@17`, `openjdk-17-jdk` |
| [Android SDK](https://developer.android.com/studio#command-tools)                                             | every Android project    | `sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"`                           |
| Android NDK (`NDK_HOME` or `<sdk>/ndk/<version>`)                                                             | `src-tauri/gen/android/` | `sdkmanager "ndk;27.2.12479018"`                                                                    |
| Rust targets `aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android` | `src-tauri/gen/android/` | `rustup target add <target>`                                                                        |

The SDK is `ANDROID_HOME`, else `ANDROID_SDK_ROOT`, else `~/Android/Sdk` (Linux), `~/Library/Android/sdk` (macOS) or `%LOCALAPPDATA%\Android\Sdk` (Windows). It must hold `cmdline-tools/latest/bin/sdkmanager`, `platform-tools`, one `platforms/android-*` and one `build-tools/*`.

## Optional

`jq`, `yq`, `curl` and `ast-grep` are checked by `-Full`. A few scripts use `jq` and `curl` when present; none of the current skills require `yq` or `ast-grep`.

Language servers for Copilot CLI are described in [LSP configuration](lsp-configuration.md).
