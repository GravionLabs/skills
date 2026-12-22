# Fakes and async tests

## Fakes

- The type under test takes a protocol in its initializer
- A fake that records calls is an `actor`, so it stays `Sendable`
- Fake only boundaries you own; wrap a platform or third-party type behind your protocol

## Async

- A test is `async` and awaits the work; the type under test exposes that work as `async`, not as a hidden `Task`
- For a callback or event that cannot be awaited use `await confirmation { confirm in ... }`; it counts calls made before the closure returns, so the closure must await the work
- A test of `@MainActor` code is `@MainActor`
- `.timeLimit(.minutes(1))` stops a test that hangs
