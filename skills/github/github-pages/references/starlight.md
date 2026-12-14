# The Starlight site

## Including repository files

Starlight has no include directive (the old VitePress setup used `<!--@include-->`). Import the Markdown file in an `.mdx` page; the path is relative to the page. `site/src/content/docs/spec.mdx`:

```mdx
---
title: Spec
---

import { Content as Spec } from '../../../../SPEC.md';

<Spec />
```

- The file stays where it is and is read at build time. Never import from `docs/adr` or internal specs.
- Its headings are missing from the page outline, its first `# ` heading repeats the title, and its relative links are not rewritten.
- When that is not enough, generate the page: a script that writes it into `src/content/docs/` before the build, listed in `.gitignore`.

## Links

- Write a link from the site root without the `base` (`/guide`): `src/lib/base-links.mts` adds it, in pages and hero actions.
- No trailing slash, except for the home page. Relative links fail the link check.

## Pages outside `src/content/docs`

Pages read in place by a `glob` loader need front matter for `starlight-links-validator`: it takes the address of a page from its place below `src/content/docs`, so a remark plugin sets `slug` in the front matter. Example: `site/src/lib/` of GravionLabs/agentlens.

## Theme

`@gravionlabs/helix-starlight` is pinned to an exact version, apart from the app's helix packages. It needs no local CSS fix.
