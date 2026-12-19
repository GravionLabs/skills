---
name: kotlin-implementation
description: 'Kotlin implementation rules (Android Gradle modules, Tauri Android plugins, ktlint) extending `implementation`. Use when writing or changing Kotlin code.'
metadata:
  requires: implementation
---

## Framework

- **Language**: Kotlin 2.x
- **Build**: `./gradlew assembleDebug`, or `./gradlew :<module>:compileDebugKotlin` for one module; always the wrapper of the project
- **Gradle**: Kotlin DSL (`*.gradle.kts`); versions, libraries and plugins in the version catalog `gradle/libs.versions.toml`, no version literal in a module build file
- **Conventions** (null safety, state types, coroutines, errors, Gradle): read `references/conventions.md` (relative to this skill's directory)
- **Tauri Android plugin** (a class annotated `@TauriPlugin`): read `references/tauri-android-plugin.md`

## Format

Run after green tests, before the commit: `pwsh <implementation dir>/scripts/Format-Changed.ps1 -Language kotlin -Extensions .kt,.kts -Command 'ktlint --format {files}'` (check only: the command `'ktlint {files}'`; a `format.kotlin` entry replaces it, references/format.md of `implementation`); `<implementation dir>` is the folder of the shared skill `implementation`, not of this skill: `../implementation` from this skill's folder, `../../shared/implementation` in a checkout of the skills repository

ktlint is formatter and linter; `.editorconfig` sets its style:

```ini
[*.{kt,kts}]
ktlint_code_style = android_studio
```

## Tests

Load `kotlin-test` for JUnit 5, MockK, coroutine tests and instrumented tests.

## Gate

`just check-changed`, once when done: `../../shared/implementation/references/gate.md`.

## Review rules

- 🔴 Lint run (`Format-Changed.ps1 -Lint -Language kotlin -Extensions .kt,.kts -Command 'ktlint {files}'` of the shared skill `implementation`) exits non-zero
- 🔴 `GlobalScope`, or a `CoroutineScope` nothing cancels
- 🔴 `catch` of `Exception` or `Throwable` around a suspending call, or `runCatching` there, without rethrowing `CancellationException`
- 🔴 Blocking I/O or `runBlocking` on the main thread
- 🔴 A `@Command` path that neither resolves nor rejects the `Invoke`, or does both
- 🔴 Hardcoded secrets; SQL built by string templates
- 🟡 `!!`, or `lateinit` where a constructor parameter or `lazy` works
- 🟡 `Dispatchers.IO`/`Default`/`Main` written into a class instead of injected
- 🟡 State as nullable fields or boolean flags instead of a `sealed` type; `var` or a mutable collection exposed in a public API
- 🟡 Version literal in a build file although the project has `gradle/libs.versions.toml`
- 🟡 `@Suppress` without a justifying comment
- 🟢 Tests follow `kotlin-test`
