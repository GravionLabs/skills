---
name: swift-implementation
description: 'Swift implementation rules (Swift 6, SwiftPM packages, Tauri iOS plugins, swift-format) extending `implementation`. Use when writing or changing Swift code.'
metadata:
  requires: implementation
---

## Framework

- **Language**: Swift 6 language mode (strict concurrency) where the package's `swift-tools-version` and dependencies allow it; never lower an existing setting
- **Build**: `swift build`, or `swift build --target <Target>`; an iOS-only package (imports `UIKit`) builds with `xcodebuild -scheme <Package> -destination 'generic/platform=iOS Simulator' build`
- **Layout**: SwiftPM: `Package.swift`, `Sources/<Target>/`, `Tests/<Target>Tests/`
- **Conventions** (concurrency, value types, optionals, errors, package manifest): read `references/conventions.md` (relative to this skill's directory)
- **Tauri iOS plugin** (a class that extends `Plugin` with `import Tauri`): read `references/tauri-ios-plugin.md`

## swift-format

swift-format is formatter and linter; `.swift-format` at the package root sets its style. A new file: `swift format dump-configuration`, saved as `.swift-format`, with the rules `NeverForceUnwrap`, `NeverUseForceTry` and `NeverUseImplicitlyUnwrappedOptionals` set to `true`. A toolchain before Swift 6 has no `swift format`: use the `swift-format` binary with the same arguments.

## Review rules

- 🔴 The lint run is strict, in `implementation` and in `code-review`: call `Format-Changed.ps1 -Lint -Language swift -Extensions .swift -Command 'swift format lint --strict {files}'` (shared skill `implementation`); without `--strict` it exits 0 on findings. Every finding blocks
- 🔴 `!`, `try!` or `as!` outside tests
- 🔴 `@unchecked Sendable` or `nonisolated(unsafe)` without a comment that names what synchronizes the access
- 🔴 `DispatchSemaphore` or `DispatchGroup.wait` to block on `async` work
- 🔴 An `@objc` command path that neither resolves nor rejects the `Invoke`, or does both
- 🟡 `Task { }` or `Task.detached` whose handle nothing keeps or cancels, where structured concurrency (`async let`, `TaskGroup`) works
- 🟡 `class` where a `struct`, `enum` or `actor` fits
- 🟡 State as optional properties or boolean flags instead of an `enum` with associated values
- 🟡 A boundary that throws an untyped `Error` the caller cannot act on
- 🟡 `@preconcurrency` or a `swift-format-ignore` comment without a justifying comment
- 🟢 Tests follow `swift-test`
