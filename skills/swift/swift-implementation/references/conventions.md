# Swift conventions

## Types and state

- `enum` with associated values for state and outcomes, consumed by a `switch` without `default`, so a new case breaks the build

## Concurrency

- An actor can change across every `await` (reentrancy): re-check the state after it
- A compiler concurrency error is fixed by isolation or `Sendable`, not by `@unchecked Sendable`

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) throw a typed error, `func load() throws(StorageError) -> Data`, with one case per thing the caller can do
- Inside a module plain `throws` is fine; `precondition` for programming errors

## Package manifest

- Commit `Package.resolved` for an executable or app, follow the repository for a library
