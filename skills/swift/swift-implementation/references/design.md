# Swift design

The border of a unit is the SwiftPM target. These rules add to `implementation`
`references/design.md`, which holds in every language; a convention of the project wins over both.

## Rules

- **The target is the border, `internal` or `package` by default.** `package` (Swift 5.9) for what
  other targets of the same package use, `public` only for what another package uses.
  - Bad: `public struct OrderRow`, used only by its own target
  - Good: `struct OrderRow`
- **Value types for data, an actor for shared state.**
  - Bad: `final class Cart` with a `var items` that several tasks change
  - Good: `struct Item` for the data, `actor Cart` for the shared list
- **A protocol needs a second implementation or a seam** (I/O a test replaces); else use the type.
  - Bad: `protocol PriceFormatting` with one pure implementation
  - Good: `protocol OrderStore`, implemented by the database and by the fake of the tests
- **No UIKit type in the domain** (`UIView`, `UIImage`, `UIColor`): pass values.
  - Bad: `func color(for order: Order) -> UIColor` in `Domain`
  - Good: `func status(of order: Order) -> Status`, and the view maps it to a color
- **Views and plugin classes hold no rules:** they show state, parse, call and `resolve` or `reject`
  (`tauri-ios-plugin.md`).

## Check

The check is the dependencies of the target in `Package.swift`, which the compiler holds. SwiftPM
does not by default reject every import of an undeclared target:
`swift build --explicit-target-dependency-import-check error` does. A system framework such as
`UIKit` is no target dependency, so the review holds that rule. The skill installs and configures
nothing by itself.
