---
name: swift-test
description: 'Swift test rules: Swift Testing (@Test, #expect, @Suite), XCTest where needed, hand-written fakes, swift test. Use when writing or running tests in a Swift project.'
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: Swift Testing (`import Testing`) for new tests; XCTest only where a dependency needs it (UI tests, performance metrics, an XCTest-based helper library)
- **Targeted run** (per commit): `swift test --filter '<Target>.<Suite>'`; unknown mapping: `swift test --filter <Target>`
- **iOS-only package** (imports `UIKit`): `xcodebuild test -scheme <Package> -destination 'platform=iOS Simulator,name=<device>'`

### Layout and Naming

- `Tests/<Target>Tests/<Type>Tests.swift`
- `@testable import` only for `internal` behavior the public API does not reach

## Writing Tests

- `@Suite struct <Type>Tests` groups; `@Test("condition and result")`; data variants of one branch are one `@Test(arguments:)`
- Unit tests cover the behavior; clearly fewer tests on the real storage or a simulator, none of the cases of a rule
- Tests run in parallel, in one process: `.serialized` only when a resource cannot be copied
- Mocking: a protocol you own plus a hand-written fake; no mocking library, because Swift cannot build a mock at run time: a library needs generated code or macros, which costs more than the fake of a small protocol

If the test needs a fake or tests `async` code, read `references/fakes-and-async.md`.

## Gotchas

- `swift test --filter` takes a regular expression; one that matches nothing runs no test and can still exit 0, so read the count
- `#expect` does not work in an `XCTestCase`, `XCTAssert` does not fail a `@Test`: never mix them in one test

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A lone `#expect(result != nil)` or `XCTAssertNotNil(result)`
- 🔴 Only call counts of a fake asserted, no assertion on a result or state, unless the call is the result (a sent message)
- 🔴 `Task.sleep` or `sleep` to wait for work to finish; await it or use `confirmation`
- 🟡 A new `XCTestCase` where no dependency needs XCTest
- 🟡 `.serialized` to hide shared mutable state
