# MockK and coroutine tests

## MockK

- `mockk<T>()` with `every { … } returns …`; suspending functions use `coEvery` and `coVerify`
- Strict mocks by default; `mockk(relaxUnitFun = true)` only for `Unit` functions
- Mock only boundaries you own; never `data` classes
- `mockkStatic` and `mockkObject` need `unmockkAll()` in `@AfterEach`

## Coroutines (`kotlinx-coroutines-test`)

```kotlin
@Test
fun `load emits the items`() = runTest {
    val dispatcher = StandardTestDispatcher(testScheduler)
    val model = ItemsModel(FakeRepository(listOf("a")), dispatcher)

    model.load()
    advanceUntilIdle()

    assertEquals(ItemsState.Loaded(listOf("a")), model.state.value)
}
```

- Every dispatcher of a test shares one `testScheduler`; pass it to the class under test (this is why dispatchers are injected)
- `StandardTestDispatcher` queues work: advance with `advanceUntilIdle()` or `runCurrent()`; virtual time skips `delay`
- Code on `Dispatchers.Main` needs `Dispatchers.setMain(...)` before and `Dispatchers.resetMain()` after each test
- A `Flow` that never completes is collected in `backgroundScope`, which `runTest` cancels
