---
name: ng-helix
description: 'Build or modify Angular UI with Helix components (@gravionlabs/helix-ui): forms, dialogs, confirmations, lists, charts. Use when a task mentions Helix.'
license: MIT
---

## Before a change

- Read the style guide that ships with the installed package, `node_modules/@gravionlabs/helix-ui/styleguide/STYLEGUIDE.md`: it is binding and says which of its other files a form, a dialog, a color or a control needs. A version without that folder: [the guide on GitHub](https://github.com/GravionLabs/helix/blob/main/docs/styleguide/STYLEGUIDE.md). The app's own `docs/STYLEGUIDE.md` extends it.
- Take inputs and outputs from the [component page](https://github.com/GravionLabs/helix/blob/main/docs/components/README.md). The type declarations of the installed package win over the page.

| Need                                       | Read                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| App shell, status bar, layout of a web app | [Helix App](https://github.com/GravionLabs/helix/blob/main/docs/HELIX-APP.md)        |
| Tauri app, updates                         | [Helix Tauri](https://github.com/GravionLabs/helix/blob/main/docs/HELIX-TAURI.md)    |
| Tokens, dark mode, density                 | [Theming](https://github.com/GravionLabs/helix/blob/main/docs/THEMING.md)            |
| Lint preset, allowlist, migration          | [Lint](https://github.com/GravionLabs/helix/blob/main/docs/LINT.md)                  |
| Component harnesses for tests              | [Testing](https://github.com/GravionLabs/helix/blob/main/docs/components/testing.md) |

## Tests

- jsdom has no layout, so a dialog finds nothing to focus: in specs that check focus, mock `HTMLElement.prototype.getClientRects` to return one rectangle.
- A button with `[loading]` stays enabled and keeps the focus: assert `aria-busy`, not `disabled`.

## Review rules

- 🔴 In an app without `@gravionlabs/helix-lint`, where no linter reports it: a raw `<button>`, `<input>`, `<select>`, `<textarea>` or `<progress>` without a Helix directive, a raw color or font size, or app CSS that sets the color of a control
- 🟡 A `helixAllow` entry whose reason does not explain the exception
