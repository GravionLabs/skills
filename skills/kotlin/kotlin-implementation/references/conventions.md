# Kotlin conventions

## Null safety

- Non-null types by default; a nullable type means "absent is a valid value"
- `?.`, `?:` and `requireNotNull(x) { "why" }` instead of `!!`
- A value from Java (platform type) gets an explicit nullability at the boundary

## State and types

- `data class` for values, `val` properties, change through `copy`
- `sealed interface` for state and outcomes, consumed by a `when` used as an expression without `else`, so a new case breaks the build
- Read-only `List`/`Map` in public APIs; keep `MutableStateFlow` private and expose `StateFlow`

## Coroutines

- Structured concurrency: every coroutine has a scope with an owner that cancels it (`viewModelScope`, `lifecycleScope`, an injected scope); `coroutineScope`/`supervisorScope` for parallel work inside a suspending function
- No `GlobalScope`
- Inject dispatchers as constructor parameters (`private val io: CoroutineDispatcher`), so tests replace them
- A `suspend` function is safe to call from the main thread: it switches with `withContext(io)` itself
- Never swallow `CancellationException`

## Errors at boundaries

- At a boundary (network, storage, platform API, plugin command) catch the specific exception and return `Result<T>` or a `sealed` error type with one case per thing the caller can do
- Inside the module let programming errors throw: `require` for arguments, `check` for state

## Gradle

- `build.gradle.kts` and `settings.gradle.kts`, no Groovy files in new modules
- Add a dependency to `gradle/libs.versions.toml` (`[versions]`, `[libraries]`, `[plugins]`), use it as `libs.<name>` or `alias(libs.plugins.<name>)`

## Naming

- One top-level class per file, named after it; `PascalCase` types, `camelCase` members, `SCREAMING_SNAKE_CASE` constants
- Visibility as narrow as possible: `private`, then `internal`
