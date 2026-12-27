# Kotlin design

The border of a unit is the Gradle module. These rules add to `implementation`
`references/design.md`, which holds in every language; a convention of the project wins over both.

## Rules

- **The module is the border, `internal` by default.** Kotlin's own default is `public`, so write
  `internal` for everything another module does not use.
  - Bad: `class OrderDao` public, used only inside `:data:orders`
  - Good: `internal class OrderDao`
- **`api` only for what the surface exposes:** `api(...)` for a dependency whose types appear in the
  public declarations of the module, `implementation(...)` for every other.
- **No Android type in the domain** (`android.*`, `androidx.*` UI and framework types): pass values,
  or an interface the Android side implements.
  - Bad: `fun label(context: Context, order: Order): String` in `:domain`
  - Good: `fun status(order: Order): Status`, and the UI maps `Status` to a string resource
- **A ViewModel holds state and calls, no rules.** A rule it would hold goes to a class without
  Android types.
  - Bad: `if (order.total > 100) discount = 0.1` in the ViewModel
  - Good: `_state.value = priceOrder(order)`
- **A plugin class maps `Invoke` to a call:** parse, call, `resolve` or `reject`
  (`tauri-android-plugin.md`).

## Check

The check is the dependencies of the module, which the compiler holds: a module sees only what its
build file declares (and what those expose with `api`). A domain module that applies
`kotlin("jvm")` and no Android plugin cannot compile an Android type. A repository that wants a
border checked cuts it as a module; the skill installs and configures nothing by itself.
