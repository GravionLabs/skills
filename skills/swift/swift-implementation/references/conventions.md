# Swift conventions

## Values and optionals

- `struct` and `enum` first; `class` only for identity, a framework base class or reference semantics, and then `final`
- `let` by default; `enum` with associated values for state and outcomes, consumed by a `switch` without `default`, so a new case breaks the build
- An optional means "absent is a valid value"; unwrap with `guard let`, `if let` or `??`
- No force unwrap (`!`), `try!`, `as!` or implicitly unwrapped optional outside tests

## Concurrency

- Types that cross an isolation domain are `Sendable`: value types get it from their stored properties
- Shared mutable state lives in an `actor`; UI state is `@MainActor`
- An actor can change across every `await` (reentrancy): re-check the state after it
- `async`/`await` instead of completion handlers; wrap a callback API with `withCheckedThrowingContinuation` and resume exactly once on every path
- Structured concurrency (`async let`, `TaskGroup`) before an unstructured `Task`; a long-running `Task` has an owner that cancels it
- Cancellation is cooperative: call `try Task.checkCancellation()` in long loops, do not swallow `CancellationError`
- A compiler concurrency error is fixed by isolation or `Sendable`, not by `@unchecked Sendable`

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) throw a typed error, `func load() throws(StorageError) -> Data`, with one case per thing the caller can do
- Inside a module plain `throws` is fine; `precondition` for programming errors

## Package manifest

- Dependencies and `platforms` are declared in `Package.swift`; a target lists only what it imports
- Commit `Package.resolved` for an executable or app, follow the repository for a library
- `public` only what another module uses; `package` for use across targets of the package

## Naming

- One main type per file, named after it; `UpperCamelCase` types, `lowerCamelCase` members and constants
- Follow the Swift API Design Guidelines for argument labels; visibility as narrow as possible
