# Lint preset: no raw controls, tokens only

The preset is the package `@gravionlabs/helix-lint` ([docs](https://github.com/GravionLabs/helix/blob/main/docs/LINT.md), ADR 0009 of GravionLabs/helix). Do not copy the `setup-oxc-husky` template; its token rules would override the preset.

```powershell
pnpm add -D @gravionlabs/helix-lint stylelint stylelint-config-standard-scss eslint @angular-eslint/template-parser
```

Versions up to 22.9.1 are empty placeholders that report nothing: install a newer one, and see a hex color and a raw `<select>` fail before you trust the run. Check the rules below in the release you install: `property-disallowed-list` (colors of a control) comes with GravionLabs/helix#1824 (closes #1822), and an update that brings it can report new findings in an app's styles; take it with an allowlist entry, as the update phase in [docs/LINT.md](https://github.com/GravionLabs/helix/blob/main/docs/LINT.md#adopting-the-preset-in-an-app) says.

## Rules of the preset

Details, messages and the allowlist phase: [docs/LINT.md](https://github.com/GravionLabs/helix/blob/main/docs/LINT.md).

| Rule                                                    | Config              | Result                                                 |
| ------------------------------------------------------- | ------------------- | ------------------------------------------------------ |
| `color-no-hex`                                          | Stylelint           | no hex colors                                          |
| `function-disallowed-list`                              | Stylelint           | no `rgb()`, `rgba()`, `hsl()`, `hsla()`                |
| `declaration-property-value-allowed-list`               | Stylelint           | `font-size` only from the type scale                   |
| `selector-disallowed-list`                              | Stylelint           | no raw control type in a selector                      |
| `property-disallowed-list`                              | Stylelint           | no background, border or text color token of a control |
| `helix/no-raw-control`                                  | ESLint, `**/*.html` | raw controls and input types with a Helix element      |
| `helix/form-directive`                                  | ESLint, `**/*.html` | a form with `hx-field`s has `hxForm`                   |
| `helix/button-look`                                     | ESLint, `**/*.html` | the look of an `hx-button` matches its job             |
| `helix/one-primary-button`                              | ESLint, `**/*.html` | one filled primary `hx-button` per view or dialog      |
| `tauri/csp`, `tauri/style-src`, `tauri/window-min-size` | `helix-lint tauri`  | the Tauri settings of a Helix app                      |

`helixAllow({ files, rules, reason })` names the exceptions, one entry per reason; it throws without one of the three.

| Config                               | Import                              | Checks                                                                                      |
| ------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `stylelint.config.mjs`               | `@gravionlabs/helix-lint/stylelint` | no hex, no `rgb()`/`hsl()`, `font-size` from `--h-font-size-*`, a keyword or `calc`/`clamp` |
| `eslint.config.mjs` (template check) | `@gravionlabs/helix-lint/eslint`    | `helix/no-raw-control` in `**/*.html`                                                       |

```js
// stylelint.config.mjs
export default {
  extends: ['stylelint-config-standard-scss', '@gravionlabs/helix-lint/stylelint'],
  ignoreFiles: ['dist/**'],
};
```

```js
// eslint.config.mjs
import helix from '@gravionlabs/helix-lint/eslint';
import { defineConfig } from 'eslint/config';

export default defineConfig({ ignores: ['dist/**'] }, helix);
```

- Existing configs (`setup-oxc-husky`): add the preset to them and keep their other rules. In `stylelint.config.mjs` remove `color-no-hex`, `function-disallowed-list`, `declaration-property-value-allowed-list` and the token-file override; in `eslint.config.mjs` add `helix` to the config list.
- Exceptions, token files with raw values included: `helixAllow({ files, rules, reason })`, exported by both imports. Stylelint: an entry of `overrides`; ESLint: a config object after `helix`. It throws without one of the three.
- `pnpm lint` runs both commands, `stylelint "**/*.{css,scss}"` and `eslint "**/*.html"` (`setup-oxc-husky` already runs the second one and `lint:styles`; give `lint:styles` this glob).
- Add both as fast checks to `.agents/config.json`:

```json
{
  "checks": [
    {
      "name": "stylelint",
      "command": "npx --no-install stylelint \"**/*.{css,scss}\"",
      "fast": true
    },
    {
      "name": "template-check",
      "command": "npx --no-install eslint \"**/*.html\"",
      "fast": true
    }
  ]
}
```
