# Fakes and async tests

## Fakes

The type under test takes a protocol in its initializer; the test passes a fake that returns canned values and records what matters.

```swift
protocol ItemStore: Sendable {
    func items() async throws -> [String]
}

struct FakeItemStore: ItemStore {
    var result: Result<[String], StoreError> = .success([])

    func items() async throws -> [String] {
        try result.get()
    }
}
```

- A fake that records calls is an `actor`, so it stays `Sendable`
- Fake only boundaries you own; wrap a platform or third-party type behind your protocol

## Async

```swift
@Test("load publishes the items")
@MainActor
func loadPublishesItems() async {
    let model = ItemsModel(store: FakeItemStore(result: .success(["a"])))

    await model.load()

    #expect(model.state == .loaded(["a"]))
}
```

- A test is `async` and awaits the work; the type under test exposes that work as `async`, not as a hidden `Task`
- For a callback or event that cannot be awaited use `await confirmation { confirm in ... }`; it counts calls made before the closure returns, so the closure must await the work
- A test of `@MainActor` code is `@MainActor`
- `.timeLimit(.minutes(1))` stops a test that hangs
