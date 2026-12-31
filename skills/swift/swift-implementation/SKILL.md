---
name: swift-implementation
description: 'Swift implementation rules (Swift 6, SwiftPM packages, Tauri iOS plugins, swift-format) extending `implementation`. Use when writing or changing Swift code.'
metadata:
  requires: implementation
---

## Framework

- **Language**: Swift 6 language mode (strict concurrency) where the package's `swift-tools-version` and dependencies allow it; never lower an existing setting
- **Build**: `swift build`, or `swift build --target <Target>`; an iOS-only package (imports `UIKit`) builds with `xcodebuild -scheme <Package> -destination 'generic/platform=iOS Simulator' build`
- **Conventions** (types and state, concurrency, errors, package manifest): read `references/conventions.md`
- **Tauri iOS plugin** (a class that extends `Plugin` with `import Tauri`): read `references/tauri-ios-plugin.md`

## swift-format

swift-format is formatter and linter; `.swift-format` at the package root sets its style. A new file: `swift format dump-configuration`, saved as `.swift-format`, with the rules `NeverForceUnwrap`, `NeverUseForceTry` and `NeverUseImplicitlyUnwrappedOptionals` set to `true`. A toolchain before Swift 6 has no `swift format`: use the `swift-format` binary with the same arguments.

## Design

Before a new file, type or target, or a change of more than about 50 lines: read `references/design.md`; it adds to the shared `references/design.md` of `implementation`.

## Review rules

- 🔴 `!`, `try!` or `as!` outside tests
- 🔴 `@unchecked Sendable` or `nonisolated(unsafe)` without a comment that names what synchronizes the access
- 🔴 `DispatchSemaphore` or `DispatchGroup.wait` to block on `async` work
- 🟡 Mutable state shared by tasks outside an `actor` or `@MainActor`
- 🟡 `Task { }` or `Task.detached` whose handle nothing keeps or cancels, where structured concurrency (`async let`, `TaskGroup`) works
- 🟡 `@preconcurrency` or a `swift-format-ignore` comment without a justifying comment
- The rules of `references/design.md` and `references/conventions.md`, for a Tauri plugin also `references/tauri-ios-plugin.md` (read them): a break the diff adds is 🟡; 🔴 for a UIKit type in a target the project names as domain, and for a command path that does not resolve or reject exactly once
