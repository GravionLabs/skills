---
name: kt-test
description: 'Kotlin test rules: JUnit 4 unit tests with hand-written fakes, instrumented tests on Android. Use when writing or running tests in a Kotlin or Android project.'
---

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: JUnit 4 (`org.junit.Test`, `org.junit.Assert`) in `src/test` and `src/androidTest`, no mock library
- **Targeted run** (per commit): `./gradlew :<module>:test<Flavor>DebugUnitTest --tests '<package>.<Class>'`; a Tauri app has the flavors `Universal`, `Arm64`, …, another module often none; unknown mapping: the same task without `--tests`
- **Instrumented**: `./gradlew connected<Flavor>DebugAndroidTest`, needs an emulator or a device

## Writing Tests

- `src/test`: unit tests on the JVM, the default. `src/androidTest`: only for device behavior (UI, framework APIs, real database)
- Android framework classes are stubs on the JVM and throw: keep logic out of them instead of turning on `returnDefaultValues`
- A boundary you own is replaced with a hand-written fake

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A lone `assertNotNull(result)` or `assertTrue(result.isSuccess)`
- 🔴 `Thread.sleep` or `runBlocking` with `delay` to wait for a coroutine
- 🟡 An instrumented test in `src/androidTest` for logic a `src/test` unit test covers
