# Tauri Android plugin

Load only for Kotlin code of a Tauri 2 mobile plugin (`android/` of the plugin crate). The Rust side follows `rust-implementation`.

## Plugin class

```kotlin
@InvokeArg
class PingArgs {
    var value: String? = null
}

@TauriPlugin
class ExamplePlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun ping(invoke: Invoke) {
        val args = invoke.parseArgs(PingArgs::class.java)
        val value = args.value ?: return invoke.reject("value is required")
        invoke.resolve(JSObject().put("value", value))
    }
}
```

- The class is a thin adapter: parse, call a plain Kotlin class that holds the logic, resolve or reject
- Every path of a `@Command` calls `invoke.resolve` or `invoke.reject` exactly once, else the frontend call hangs
- Arguments are an `@InvokeArg` class with `var` properties and defaults; they are untrusted input
- Commands start on the main thread: launch long work in a scope of the plugin on an injected dispatcher, resolve inside it
- Reject with a message the user may see; log internals, do not return them

## Permissions

- Declare Android permissions in the plugin's `AndroidManifest.xml` and in the annotation: `@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.CAMERA], alias = "camera")])`
- Before the protected call: `if (getPermissionState("camera") != PermissionState.GRANTED)`, then `requestPermissionForAlias("camera", invoke, "cameraPermissionCallback")`
- The `@PermissionCallback` method re-checks the state and rejects when the user denied it
- Request only what a command needs, when it needs it

## Wiring

- The Rust crate registers the class (`register_android_plugin("<package>", "ExamplePlugin")`) and lists the command in its `build.rs`
- The frontend may call a command only when a capability grants the plugin permission for it
