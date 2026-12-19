---
name: swift-test
description: 'Swift test rules: Swift Testing (@Test, #expect, @Suite), XCTest where needed, hand-written fakes, swift test. Use when writing or running tests in a Swift project.'
---

## Prerequisites

- Swift 6 toolchain (Xcode 16 or newer on macOS), `Package.swift` at the package root
- A package that imports `UIKit` needs Xcode and an iOS Simulator

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: Swift Testing (`import Testing`) for new tests; XCTest only where a dependency needs it (UI tests, performance metrics, an XCTest-based helper library)
- **Run all**: `swift test`
- **Targeted run** (per commit): `swift test --filter '<Target>.<Suite>'`; unknown mapping: `swift test --filter <Target>`
- **iOS-only package**: `xcodebuild test -scheme <Package> -destination 'platform=iOS Simulator,name=<device>'`
- **Coverage**: `swift test --enable-code-coverage`

### Layout and Naming

- `Tests/<Target>Tests/<Type>Tests.swift`, one `.testTarget` per target in `Package.swift`
- `@testable import` only for `internal` behavior the public API does not reach

## Writing Tests

- `@Suite struct <Type>Tests` groups; `init` and, for a `class` or `actor` suite, `deinit` set up and tear down
- `@Test("condition and result")`; data variants of one branch are one `@Test(arguments:)`
- `#expect` for checks, `try #require` for preconditions and unwrapping
- Errors: `#expect(throws: StorageError.notFound) { try store.load(id) }` (the error type is `Equatable`)
- Tests run in parallel: no shared mutable state; `.serialized` only when a resource cannot be copied
- Mocking: a protocol you own plus a hand-written fake; no mocking library

If the test needs a fake or tests `async` code, read `references/fakes-and-async.md` (relative to this skill's directory).

## Gotchas

- `swift test --filter` takes a regular expression; one that matches nothing runs no test and can still exit 0, so read the count
- `#expect` does not work in an `XCTestCase`, `XCTAssert` does not fail a `@Test`: never mix them in one test

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A lone `#expect(result != nil)` or `XCTAssertNotNil(result)`
- 🔴 Only call counts of a fake asserted, no assertion on a result or state
- 🔴 `Task.sleep` or `sleep` to wait for work to finish; await it or use `confirmation`
- 🟡 A new `XCTestCase` where no dependency needs XCTest
- 🟡 `.serialized` to hide shared mutable state
