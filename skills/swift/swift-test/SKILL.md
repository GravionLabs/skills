---
name: swift-test
description: 'Swift test rules: Swift Testing (@Test, #expect, @Suite), XCTest where needed, hand-written fakes, swift test. Use when writing or running tests in a Swift project.'
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: Swift Testing (`import Testing`) for new tests; XCTest only where a dependency needs it (UI tests, performance metrics, an XCTest-based helper library)
- **Targeted run** (per commit): `swift test --filter '<Target>.<Suite>'`; unknown mapping: `swift test --filter <Target>`
- **iOS-only package** (imports `UIKit`): `xcodebuild test -scheme <Package> -destination 'platform=iOS Simulator,name=<device>'`

## Writing Tests

- `@Suite struct <Type>Tests` groups; `@Test("condition and result")`; data variants of one branch are one `@Test(arguments:)`
- `@testable import` only for `internal` behavior the public API does not reach
- Tests run in parallel: `.serialized` only when a resource cannot be copied
- Mocking: a protocol you own plus a hand-written fake; no mocking library, because Swift cannot build a mock at run time: a library needs generated code or macros, which costs more than the fake of a small protocol
- A fake that records calls is an `actor`, so it stays `Sendable`; a platform or third-party type is wrapped behind your protocol, not faked itself
- A test is `async` and awaits the work; the type under test exposes that work as `async`, not as a hidden `Task`
- For a callback or event that cannot be awaited use `await confirmation { confirm in ... }`; it counts calls made before the closure returns, so the closure must await the work
- `.timeLimit(.minutes(1))` stops a test that hangs

## Gotchas

- `swift test --filter` takes a regular expression; one that matches nothing runs no test and can still exit 0, so read the count
- `#expect` does not work in an `XCTestCase`, `XCTAssert` does not fail a `@Test`: never mix them in one test

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🟡 A new `XCTestCase` where no dependency needs XCTest
