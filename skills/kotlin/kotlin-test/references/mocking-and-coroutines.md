# MockK and coroutine tests

## MockK

- Mock only boundaries you own; never `data` classes
- Strict mocks by default; `mockk(relaxUnitFun = true)` only for `Unit` functions
- `mockkStatic` and `mockkObject` need `unmockkAll()` in `@AfterEach`

## Coroutines (`kotlinx-coroutines-test`)

- Every dispatcher of a test shares one `testScheduler`: build `StandardTestDispatcher(testScheduler)` and pass it to the class under test (this is why dispatchers are injected)
- `StandardTestDispatcher` queues work: advance with `advanceUntilIdle()` or `runCurrent()`
- Code on `Dispatchers.Main` needs `Dispatchers.setMain(...)` before and `Dispatchers.resetMain()` after each test
- A `Flow` that never completes is collected in `backgroundScope`, which `runTest` cancels
