# Swift conventions

## Types and state

- `class` only for identity, a framework base class or reference semantics, and then `final`
- `enum` with associated values for state and outcomes, consumed by a `switch` without `default`, so a new case breaks the build
- No force unwrap (`!`), `try!`, `as!` or implicitly unwrapped optional outside tests

## Concurrency

- Shared mutable state lives in an `actor`; UI state is `@MainActor`
- An actor can change across every `await` (reentrancy): re-check the state after it
- Wrap a callback API with `withCheckedThrowingContinuation` and resume exactly once on every path
- Structured concurrency (`async let`, `TaskGroup`) before an unstructured `Task`; a long-running `Task` has an owner that cancels it
- Cancellation is cooperative: call `try Task.checkCancellation()` in long loops, do not swallow `CancellationError`
- A compiler concurrency error is fixed by isolation or `Sendable`, not by `@unchecked Sendable`

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) throw a typed error, `func load() throws(StorageError) -> Data`, with one case per thing the caller can do
- Inside a module plain `throws` is fine; `precondition` for programming errors

## Package manifest

- A target lists only the dependencies it imports
- Commit `Package.resolved` for an executable or app, follow the repository for a library
