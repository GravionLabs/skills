# ADR 0019: Inline Angular templates up to 3 lines

- Status: Proposed
- Date: 2026-12-02
- Issues: #1345
- Amends: [ADR 0006](0006-oxlint-and-oxfmt-are-the-lint-and-format-standard.md) (the rule that components keep every template in `.html` files)

## Context

ADR 0006 keeps every component template in a `.html` file: an inline `template:` outside spec files is a lint error, so ESLint never has to read `.ts` files. That rule was written for the whole template, however small.

While planning the Angular 22.3 update (#1336), the Angular 22 CLI was checked. It generates inline templates for libraries, and its AI rules recommend inline templates for small components. A component whose template is a few lines then needs two files where one would read better, and the lint rule forces the split.

## Decision

- A component may keep its template inline when the template has at most 3 lines. Larger templates stay in an `.html` file.
- `@angular-eslint/component-max-inline-declarations` with `template: 3` enforces the limit.
- ESLint lints the inline templates of component `.ts` files through `angular.processInlineTemplates`. oxlint still does not lint templates.
- ADR 0006 stays valid except for its rule on inline templates, which this ADR replaces with the limit above.

## Consequences

- Small components are one file, not two.
- ESLint parses the `.ts` files of components, so the Angular lint run gets slower. ADR 0006 had removed that cost.
- The limit is counted in lines, so a 3-line template with long lines still passes; the formatter (oxfmt) decides the line breaks.
- The lint rule and its configuration move from "no inline templates" to "at most 3 lines"; the lint templates work (#1346) and the skills (#1337, #1347) follow this ADR.

## Alternatives

- **Keep 0 inline lines (ADR 0006 as it stands).** Simple and keeps ESLint away from `.ts` files, but every small component needs a second file, against the Angular CLI's own default for libraries.
- **No limit.** Lets any template go inline; a large template then hides in a `.ts` file, and ESLint reads all component code for templates.
