# Kotlin conventions

## State and types

- `sealed interface` for state and outcomes, consumed by a `when` used as an expression without `else`, so a new case breaks the build

## Coroutines

- Inject dispatchers as constructor parameters (`private val io: CoroutineDispatcher`), so tests replace them
- A `suspend` function is safe to call from the main thread: it switches with `withContext(io)` itself

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) catch the specific exception and return `Result<T>` or a `sealed` error type with one case per thing the caller can do
- Inside the module let programming errors throw
