---
name: ui-styleguide
description: 'UI style guide (docs/STYLEGUIDE.md). Use for "add a style guide", "add a style guide on Helix", "update the style guide", "audit the UI against the style guide", `/ui-styleguide sync|audit|extends`.'
---

Gives a project a short core style guide and deep-dive files that an agent reads only when a task touches the topic. Framework-neutral.

## When to use

- A project with a UI has no `docs/STYLEGUIDE.md`, or agents drift from its look and behavior.
- Not for generating the design itself: the skill copies and fills a template with the project's real rules.

## Modes

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

- **Add** (default): the guide is missing or incomplete; see `## Steps`.
- **Extends** (`/ui-styleguide extends <path>`, "add a style guide on Helix"): create a project guide that names a base guide and lists only its own rules and deviations; follow [references/extends.md](references/extends.md).
- **Sync** (`/ui-styleguide sync`, "update the style guide"): compare the guide with the code and the template and propose a diff, written only after approval; follow [references/sync.md](references/sync.md).
- **Audit** (`/ui-styleguide audit [<names>…]`, "audit the UI against the style guide"): check screenshots of the views against the review rubric, report per view, draft PBIs for the top fixes on request; follow [references/audit.md](references/audit.md).

## Steps

1. Look for `docs/STYLEGUIDE.md`. If it exists, use the sync mode (`references/sync.md`); never overwrite.
2. Copy `templates/STYLEGUIDE.md` to `docs/STYLEGUIDE.md` and `templates/styleguide/*.md` to `docs/styleguide/`.
3. Fill every `<placeholder>` from the project: the token file, the real components, the real rules. Drop a deep-dive file and its link when the project has nothing to say there.
4. In the report to the user, say where the guide is.
5. For an existing UI repository, follow `references/fill.md` to derive the first guide from its tokens and components.

## Rules

- Document roles, not values: the guide says "primary action", the CSS token file holds the hex value. A value in the guide goes stale.
- Rules are measurable: "buttons are at least 32px high" can be checked, "buttons feel balanced" cannot.
- Nothing is invented: every rule comes from a file you read. A point the code does not settle is an `Open: <question>` line, never a guess.
- The core file has at most 100 lines; detail goes into a deep-dive file.
- An existing guide is changed, and an issue is created, only after the user approved what was shown; silence or a question is no approval.
