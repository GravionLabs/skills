# /ui-styleguide

## Usage

`/ui-styleguide [extends <path> | sync | audit [<names>…]]`

Without a mode it adds `docs/STYLEGUIDE.md` and its deep-dive files from the templates.

## Arguments and flags

- no mode: add the guide when `docs/STYLEGUIDE.md` is missing. An existing guide is never overwritten; use `sync`.
- `extends <path>`: create a project guide on the base guide at `<path>` (its core file, relative to the repository root) that holds only the project's own rules and deviations.
- `sync`: compare the guide with the code and the template and propose a diff, written only after approval.
- `audit [<names>…]`: check screenshots of the views against the review rubric and report per view. `<names>` keeps the views whose file name or path contains one of them. PBI drafts for the top fixes on request.
- `help` (or `--help`, `-h`): print this text.

## Examples

- `/ui-styleguide`: add the guide to a project that has none.
- `/ui-styleguide extends node_modules/<package>/<guide path>/STYLEGUIDE.md`: a guide on a design system.
- `/ui-styleguide sync`: propose a diff after tokens or components changed.
- `/ui-styleguide audit`: review all views of the screenshot folder you name.
- `/ui-styleguide audit settings login`: review only the views whose name contains `settings` or `login`.

## Config

none

## See also

- `code-review`: reads the review rubric of the guide for a UI change.
