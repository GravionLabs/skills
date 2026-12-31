---
name: kt-implementation
description: 'Kotlin implementation rules (Android Gradle modules, Tauri Android plugins, ktlint) extending `implementation`. Use when writing or changing Kotlin code.'
metadata:
  requires: implementation
---

## Framework

- **Build**: `./gradlew assembleDebug`, or `./gradlew :<module>:compileDebugKotlin` for one module; always the wrapper of the project
- **Conventions** (state types, coroutines, errors): read `references/conventions.md`
- **Tauri Android plugin** (a class annotated `@TauriPlugin`): read `references/tauri-android-plugin.md`

## ktlint

ktlint is formatter and linter; `.editorconfig` sets its style:

```ini
[*.{kt,kts}]
ktlint_code_style = android_studio
```

## Design

Before a new file, type or module, or a change of more than about 50 lines: read `references/design.md`; it adds to the shared `references/design.md` of `implementation`.

## Review rules

- 🔴 `GlobalScope`, or a `CoroutineScope` nothing cancels
- 🔴 `catch` of `Exception` or `Throwable` around a suspending call, or `runCatching` there, without rethrowing `CancellationException`
- 🟡 A declaration left `public` that no other module uses, or `api` for a dependency whose types the public surface does not expose
- 🟡 `!!`, or `lateinit` where a constructor parameter or `lazy` works
- 🟡 `Dispatchers.IO`/`Default`/`Main` written into a class instead of injected
- 🟡 `var` or a mutable collection exposed in a public API
- 🟡 `@Suppress` without a justifying comment
- The rules of `references/design.md` and `references/conventions.md`, for a Tauri plugin also `references/tauri-android-plugin.md` (read them): a break the diff adds is 🟡; 🔴 for an Android type in a module the project names as domain, and for a `@Command` path that does not resolve or reject exactly once
