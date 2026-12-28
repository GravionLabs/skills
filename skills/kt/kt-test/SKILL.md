---
name: kt-test
description: 'Kotlin test rules: JUnit 5 and MockK unit tests, runTest, JUnit 4 instrumented tests on Android. Use when writing or running tests in a Kotlin or Android project.'
---

## Prerequisites

- Gradle wrapper (`./gradlew`) at the project root, and the JDK the project asks for
- Instrumented tests need an emulator or a device

## Test Runner

Defaults below; override: `implementation`.

- **Framework**: JUnit 5 (Jupiter) for unit tests in `src/test`; on an Android module through the Gradle plugin `de.mannodermaus.android-junit5`, on a JVM module with `tasks.test { useJUnitPlatform() }`
- **Run all**: `./gradlew test`
- **Targeted run** (per commit): `./gradlew :<module>:testDebugUnitTest --tests '<package>.<Class>'` (JVM module: `:<module>:test`); unknown mapping: `./gradlew :<module>:testDebugUnitTest`
- **Instrumented**: `./gradlew connectedDebugAndroidTest`

### Layout and Naming

- `src/test/kotlin`: unit tests on the JVM, the default
- `src/androidTest/kotlin`: only for device behavior (UI, framework APIs, real database); JUnit 4 with `AndroidJUnitRunner`, because AGP has no JUnit 5 runner there
- `<Class>Test`; test names in backticks state condition and result

## Writing Tests

- Group by method or state with `@Nested inner class`; data variants of one branch are one `@ParameterizedTest`
- Assert on the returned value or `sealed` case
- A boundary you own is replaced with MockK or a hand-written fake, both equal; which when: `implementation` `references/test-quality.md`

If the test mocks with MockK or tests coroutines or a `Flow`, read `references/mocking-and-coroutines.md` (relative to this skill's directory).

## Gotchas

- In `src/test` import `org.junit.jupiter.api.Test`, in `src/androidTest` `org.junit.Test`: the wrong one is silently not run
- Android framework classes are stubs on the JVM and throw: keep logic out of them instead of turning on `returnDefaultValues`
- A parameterized test needs the artifact `junit-jupiter-params`

## Review rules

Bar for a new test: `implementation` `references/test-quality.md`; catalog: `code-review` `references/test-antipatterns.md`. Forms here:

- 🔴 A lone `assertNotNull(result)` or `assertTrue(result.isSuccess)`
- 🔴 Only `verify` or `coVerify` calls, no assertion on a result or state, unless the call is the result (a sent message)
- 🔴 `Thread.sleep` or `runBlocking` with `delay` to wait for a coroutine; use `runTest`
- 🟡 `mockk(relaxed = true)` that hides which calls the test depends on
- 🟡 An instrumented test in `src/androidTest` for logic a `src/test` unit test covers
