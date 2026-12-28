# Kotlin design

The border of a unit is the Gradle module. These rules add to `implementation`
`references/design.md`, which holds in every language; a convention of the project wins over both.

## Rules

- **`internal` by default.** Kotlin's own default is `public`, so write `internal` for everything
  another module does not use.
- **`api(...)` only** for a dependency whose types appear in the public declarations of the module.
- **No Android type in the domain** (`android.*`, `androidx.*` UI and framework types): the domain
  returns a value (`fun status(order: Order): Status`) and the UI maps it to a string resource.
- **A rule is a function of values**, the time included, in a class without Android types. Its unit
  tests call it directly in `src/test` and cover its cases.
- **A ViewModel holds state and calls, no rules:** `_state.value = priceOrder(order)`. It takes the
  storage as a small interface with only the methods it calls, not the DAO or the database.
- **A plugin class maps `Invoke` to a call:** parse, call, `resolve` or `reject`
  (`tauri-android-plugin.md`).

## Check

The compiler holds the border: a domain module that applies `kotlin("jvm")` and no Android plugin
cannot compile an Android type. A repository that wants a border checked cuts it as a module; the
skill installs and configures nothing by itself.
