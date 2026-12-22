# Kotlin conventions

## State and types

- A value from Java (platform type) gets an explicit nullability at the boundary
- `sealed interface` for state and outcomes, consumed by a `when` used as an expression without `else`, so a new case breaks the build
- Read-only `List`/`Map` in public APIs; keep `MutableStateFlow` private and expose `StateFlow`

## Coroutines

- Every coroutine has a scope with an owner that cancels it (`viewModelScope`, `lifecycleScope`, an injected scope), never `GlobalScope`
- Inject dispatchers as constructor parameters (`private val io: CoroutineDispatcher`), so tests replace them
- A `suspend` function is safe to call from the main thread: it switches with `withContext(io)` itself
- Never swallow `CancellationException`

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) catch the specific exception and return `Result<T>` or a `sealed` error type with one case per thing the caller can do
- Inside the module let programming errors throw

## Gradle

- No Groovy files in new modules
- Add a dependency to the version catalog `gradle/libs.versions.toml`, use it as `libs.<name>` or `alias(libs.plugins.<name>)`
