---
name: kt-implementation
description: 'Kotlin implementation rules (Android Gradle modules, Tauri Android plugins, ktlint) extending `implementation`. Use when writing or changing Kotlin code.'
metadata:
  requires: implementation
---

## Framework

- **Language**: Kotlin 2.x
- **Build**: `./gradlew assembleDebug`, or `./gradlew :<module>:compileDebugKotlin` for one module; always the wrapper of the project
- **Gradle**: Kotlin DSL (`*.gradle.kts`); versions, libraries and plugins in the version catalog `gradle/libs.versions.toml`, no version literal in a module build file
- **Conventions** (state types, coroutines, errors, Gradle): read `references/conventions.md` (relative to this skill's directory)
- **Tauri Android plugin** (a class annotated `@TauriPlugin`): read `references/tauri-android-plugin.md`

## ktlint

ktlint is formatter and linter; `.editorconfig` sets its style:

```ini
[*.{kt,kts}]
ktlint_code_style = android_studio
```

## Design

Before a new file, type or module, or a change of more than about 50 lines: read `references/design.md` (relative to this skill's directory); it adds to the shared `references/design.md` of `implementation`.

## Review rules

- 🔴 `GlobalScope`, or a `CoroutineScope` nothing cancels
- 🔴 `catch` of `Exception` or `Throwable` around a suspending call, or `runCatching` there, without rethrowing `CancellationException`
- 🔴 Blocking I/O or `runBlocking` on the main thread
- 🔴 A `@Command` path that neither resolves nor rejects the `Invoke`, or does both
- 🔴 An Android type the diff adds to a module that the project names as domain
- 🟡 A declaration left `public` that no other module uses, or `api` for a dependency whose types the public surface does not expose
- 🟡 An Android type in domain code of a module the project does not name as domain
- 🟡 A rule in a ViewModel or a plugin class
- 🟡 `!!`, or `lateinit` where a constructor parameter or `lazy` works
- 🟡 `Dispatchers.IO`/`Default`/`Main` written into a class instead of injected
- 🟡 State as nullable fields or boolean flags instead of a `sealed` type; `var` or a mutable collection exposed in a public API
- 🟡 Version literal in a build file although the project has `gradle/libs.versions.toml`
- 🟡 `@Suppress` without a justifying comment
- 🟢 Tests follow `kt-test`
