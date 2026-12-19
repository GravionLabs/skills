# Tauri iOS plugin

Load only for Swift code of a Tauri 2 mobile plugin (`ios/` of the plugin crate). The Rust side follows `rust-implementation`.

## Package

`ios/Package.swift` depends on the `Tauri` package that the plugin's build copies next to it:

```swift
dependencies: [.package(name: "Tauri", path: "../.tauri/tauri-api")],
targets: [.target(name: "tauri-plugin-example", dependencies: [.byName(name: "Tauri")], path: "Sources")]
```

- Keep the `swift-tools-version` of the generated template; raising it can switch the language mode and break the build against `Tauri`
- `.tauri/` is generated: never edit or commit it

## Plugin class

```swift
import Tauri
import UIKit

class PingArgs: Decodable {
    let value: String?
}

class ExamplePlugin: Plugin {
    @objc public func ping(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(PingArgs.self)
        guard let value = args.value else {
            invoke.reject("value is required")
            return
        }
        invoke.resolve(["value": value])
    }
}

@_cdecl("init_plugin_example")
func initPlugin() -> Plugin {
    return ExamplePlugin()
}
```

- The class is a thin adapter: parse, call a plain Swift type that holds the logic, resolve or reject
- Every path of a command calls `invoke.resolve` or `invoke.reject` exactly once, else the frontend call hangs; a thrown error rejects, so do not reject and throw
- Arguments are a `Decodable` type, optional where the frontend may omit them; they are untrusted input
- Do not block in a command: start a `Task` for `async` work and resolve or reject inside it, in a `do`/`catch`
- Touch UIKit only on the main actor
- Reject with a message the user may see; log internals, do not return them

## Permissions

- Each protected API needs its usage description key (e.g. `NSCameraUsageDescription`) in the app's `Info.plist`, else the app is terminated on access
- Override `checkPermissions` and `requestPermissions` to report and request the state; a command checks the state before the protected call and rejects when denied
- Request only what a command needs, when it needs it

## Wiring

- The Rust crate declares `tauri::ios_plugin_binding!(init_plugin_example);`, registers it with `api.register_ios_plugin(init_plugin_example)` and lists the command in its `build.rs`
- The frontend may call a command only when a capability grants the plugin permission for it

## Testing

The package imports `Tauri` and `UIKit`, so `swift test` on the host does not build it: put the logic in a separate package without those imports and test it there.
