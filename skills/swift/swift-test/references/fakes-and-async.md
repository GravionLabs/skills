# Fakes and async tests

## Fakes

- A fake that records calls is an `actor`, so it stays `Sendable`
- A platform or third-party type is wrapped behind your protocol, not faked itself

## Async

- A test is `async` and awaits the work; the type under test exposes that work as `async`, not as a hidden `Task`
- For a callback or event that cannot be awaited use `await confirmation { confirm in ... }`; it counts calls made before the closure returns, so the closure must await the work
- `.timeLimit(.minutes(1))` stops a test that hangs
