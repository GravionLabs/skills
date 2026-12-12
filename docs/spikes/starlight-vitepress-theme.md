# Spike: the agentlens docs on Astro Starlight with a VitePress-like theme

Issue: #1676 (Feature #1675). For the ADR PBI #1677. Date: 2026-12-12.

Built: the documentation of GravionLabs/agentlens (`docs/`, today VitePress 1.6.4 in `site/`) with **Astro 7.5.1, Starlight 0.43.3, astro-mermaid 2.2.2** (the latest stable versions on that date) and a theme draft that copies the VitePress default theme. Both sites were built from agentlens `main` at `71a573b2`.

**Spike code:** commit `4736b77c` on the branch `spike/1676-starlight` of agentlens (folder `site-starlight/` and the page `docs/spike-theme-sample.md`). The branch is not merged. **It is not on GitHub yet**: the delivery bot has no push permission on GravionLabs/agentlens (HTTP 403). The commit is kept as a git bundle in the run's state folder (`1676.spike-starlight.bundle`). Someone with write access can publish it with `git fetch <bundle> spike/1676-starlight:spike/1676-starlight` and `git push origin spike/1676-starlight`.

## Result in short

- **Look:** the theme draft comes close to VitePress at desktop width in light and dark: colors, Inter, header, sidebar, outline, callouts, code blocks, tables and the home hero with feature cards (screenshots below). Narrow width differs more: the header of the draft is broken there (no logo or title, the nav links overflow the bar, the switch is clipped, no menu button on the home page), and the mobile bar and the outline toggle are Starlight's.
- **Remaining gap:** about 2 days (12 to 17 h) of CSS and three to four more component overrides ([list](#visible-differences-that-are-left)). The draft has no single-page-app navigation, and nothing cheap adds it.
- **Upkeep:** 4 overridden components, plus CSS that targets Starlight's internal class names. Both can break on a Starlight minor update (0.x). A shared theme package with a pinned Starlight version (as `@sentry/starlight-theme` does) contains that risk.
- **Cost:** about the same build time. On content pages, about 35 % less JavaScript at load. Output is 2.7 times larger with Mermaid and the same size without it.

## Setup

| Concern    | VitePress (today)                                          | Starlight spike                                                                                                                  |
| ---------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Pages      | `srcDir: ../docs`, `srcExclude`, `rewrites` README → index | content collection with a `glob` loader on `../docs`, the same exclusions, `generateId` maps `README` to the folder's index      |
| Title      | first `# ` heading                                         | wrapped `parseData`: `title` from the first `# ` heading; a remark plugin drops the heading from the body                        |
| Home       | `layout: home`, `hero`, `features`                         | the same front matter, mapped to `template: splash` + `hero`, and `features` through `docsSchema({ extend })`                    |
| Links      | markdown-it plugin `repoLinksPlugin`                       | remark plugin: the same `repoLink()` of `site/.vitepress/repo-links.ts`, then `x.md` → `/x/`                                     |
| Sidebar    | `sidebarOf(readme)`                                        | the same `sidebarOf(readme)`, with a trailing slash added to each link                                                           |
| Search     | local (MiniSearch)                                         | Pagefind (built in): 20 pages indexed                                                                                            |
| Dead links | build fails                                                | not checked by default; needs the plugin `starlight-links-validator`. The spike checked the output: 477 internal links, 0 broken |

All 19 pages of the VitePress build, the sidebar and the search are built. The 20th page on both sites is `spike-theme-sample`, a page of the spike only, with callouts, code, a diagram and a table.

Gotchas met on the way:

- Astro 7 renders Markdown with Sätteri by default. Remark plugins need `unified()` from `@astrojs/markdown-remark` as `markdown.processor`.
- Starlight's asides plugin runs before user remark plugins. The GitHub alert syntax (`> [!TIP]`, the syntax that VitePress and GitHub both render) is therefore turned into Starlight's aside markup as raw HTML. A directive node or `data.hName` made at that point is not rendered.
- `@astrojs/starlight/constants` is not exported. `PAGE_TITLE_ID` (`_top`) is copied into the Hero override.

## Theme draft

`site-starlight/src/styles/vitepress.css` defines the VitePress 1.6 tokens (`--vp-c-*` for light and dark) and maps them onto Starlight's (`--sl-color-*`, fonts, nav height 4rem, sidebar 17rem, content width 43rem). It then styles:

- the header: search next to the title, the nav, the switch and the GitHub icon in VitePress order;
- the sidebar: no highlight box, brand color for the current page;
- the headings: 32/24/20 px, a divider above each h2;
- links, inline code in the brand color, tables;
- callouts: Starlight asides styled as VitePress custom blocks;
- the outline: "On this page" with a divider line;
- prev/next pagination.

Code blocks use Expressive Code with `github-light`/`github-dark` (the VitePress Shiki themes), no frame, 8 px radius and the VitePress block background. The font is Inter Variable from `@fontsource-variable/inter`.

Overridden Starlight components:

| Component     | Why                                                                                                                                                  | Breaks when                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `Hero`        | VitePress hero: name in the brand color, text, tagline, pill buttons, feature cards                                                                  | the route data or the hero schema changes                            |
| `SocialIcons` | Starlight has no top navigation; the nav links (Guide, Download, Try the app, GitHub) are put before the icons, so they also land in the mobile menu (pages with a sidebar only; see difference 14) | the header or the mobile menu footer stop rendering `SocialIcons`    |
| `ThemeSelect` | the VitePress light/dark switch instead of the dark/light/auto select; it writes Starlight's `starlight-theme` key                                   | the key or `data-theme` handling of `ThemeProvider` changes          |
| `Footer`      | VitePress footer message on the home page                                                                                                            | the footer gains parts (they would be missing on the home page only) |

The CSS also depends on internal class names and elements of Starlight: `.header`, `.right-group`, `.social-icons`, `.sidebar-content`, `.sidebar-pane`, `starlight-toc`, `.pagination-links`, `.starlight-aside__*`, `site-search`. They are not public API either.

## Screenshots

VitePress on the left, Starlight on the right. Each pair has the same viewport: desktop 1440×900, narrow 390×844.

### Home

|         | Light                                                                     | Dark                                                                    |
| ------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Desktop | ![Home, desktop, light](starlight-vitepress-theme/home-desktop-light.jpg) | ![Home, desktop, dark](starlight-vitepress-theme/home-desktop-dark.jpg) |
| Narrow  | ![Home, narrow, light](starlight-vitepress-theme/home-narrow-light.jpg)   | ![Home, narrow, dark](starlight-vitepress-theme/home-narrow-dark.jpg)   |

### Getting started (`/guide/getting-started`)

|         | Light                                                                                           | Dark                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Desktop | ![Getting started, desktop, light](starlight-vitepress-theme/getting-started-desktop-light.jpg) | ![Getting started, desktop, dark](starlight-vitepress-theme/getting-started-desktop-dark.jpg) |
| Narrow  | ![Getting started, narrow, light](starlight-vitepress-theme/getting-started-narrow-light.jpg)   | ![Getting started, narrow, dark](starlight-vitepress-theme/getting-started-narrow-dark.jpg)   |

### The analyses (`/guide/analyses`)

|         | Light                                                                             | Dark                                                                            |
| ------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Desktop | ![Analyses, desktop, light](starlight-vitepress-theme/analyses-desktop-light.jpg) | ![Analyses, desktop, dark](starlight-vitepress-theme/analyses-desktop-dark.jpg) |
| Narrow  | ![Analyses, narrow, light](starlight-vitepress-theme/analyses-narrow-light.jpg)   | ![Analyses, narrow, dark](starlight-vitepress-theme/analyses-narrow-dark.jpg)   |

### Theme sample (callouts, code, diagram, table; spike page)

| Light                                                                         | Dark                                                                        |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ![Sample, desktop, light](starlight-vitepress-theme/sample-desktop-light.jpg) | ![Sample, desktop, dark](starlight-vitepress-theme/sample-desktop-dark.jpg) |

## Visible differences that are left

| #   | Difference                                                                                                                                                                              | Effort to close                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | Header: the search box starts at the content column and is wider; in VitePress it sits just right of the sidebar and is compact                                                         | 1 h CSS on the header grid                                                                                                |
| 2   | Nav: "GitHub" has no external-link arrow (↗)                                                                                                                                            | 15 min in the `SocialIcons` override                                                                                      |
| 3   | Code blocks: no language label at the top right                                                                                                                                         | 30 min CSS (`pre[data-language]::before`), or 2 h as an Expressive Code plugin                                            |
| 4   | Code blocks at narrow width: VitePress runs them edge to edge without a radius; Starlight keeps them inset and rounded                                                                  | 15 min CSS                                                                                                                |
| 5   | Sidebar: Starlight draws a vertical line left of the items and indents them                                                                                                             | 15 min CSS                                                                                                                |
| 6   | Page title and outline sit about 15 to 35 px higher than in VitePress; the content column starts further right at 1440 px                                                               | 30 min CSS                                                                                                                |
| 7   | Outline: no brand-colored marker on the active entry                                                                                                                                    | 30 min CSS                                                                                                                |
| 8   | Narrow width: VitePress has a bar with "Menu" and "On this page"; Starlight has an "On this page" dropdown that names the current section, a round menu button and a search icon button | 3 to 4 h: override `MobileTableOfContents` and `MobileMenuToggle` (2 more overrides)                                      |
| 9   | Home hero: about 25 px lower, and the feature cards are wider at 1440 px                                                                                                                | 30 min CSS                                                                                                                |
| 10  | Search dialog: Pagefind's modal and result list look different from VitePress's (results with excerpts)                                                                                 | 2 to 4 h CSS on the Pagefind UI, or override `Search` (1 more override)                                                   |
| 11  | Footer texts: "Edit page" and "Previous"/"Next" instead of "Edit this page on GitHub" and "Previous page"/"Next page"                                                                   | 30 min: UI strings in `src/content/i18n/en.json`                                                                          |
| 12  | Navigation: VitePress is a single-page app (no reload between pages); Starlight loads every page in full                                                                                | not closable cheaply: Starlight does not support Astro's `<ClientRouter />` itself; only community plugins add it. Accept |
| 13  | 404 page: Starlight's own, not VitePress's "PAGE NOT FOUND"                                                                                                                             | 30 min (a `404.md` page)                                                                                                  |
| 14  | Narrow width, header broken: no logo or site title, the nav labels wrap and spill below the bar ("the", "app" of "Try the app"), the theme switch is clipped at the right edge, and the home page has no menu button (`home-narrow-light.jpg`, `getting-started-narrow-dark.jpg`). Cause: the draft's `.header .right-group { display: flex }` undoes Starlight's narrow-width hiding of the right group, so the nav of the `SocialIcons` override, the switch and the icons take the whole bar. The home page uses the `splash` template, which has no sidebar and therefore no menu button, so without the header nav its links are unreachable | 2.5 to 3.5 h: 30 min to scope the header rules to `min-width: 50rem`; 2 to 3 h for a menu on the home page, either by overriding `Header` or by extending the `MobileMenuToggle` override of item 8 to splash pages (1 more override, or none when shared with item 8) |

Items 1 to 7, 9, 11 and 13 are CSS or text, about 4 to 5 h. Items 8 and 10 add 5 to 8 h and up to 3 more overrides. Item 14 adds 2.5 to 3.5 h and up to 1 more override. In total 12 to 17 h, about 2 days, and up to 4 more overrides. Item 12 stays.

## Mermaid, Vue components, pages outside the content folder

- **Mermaid:** the `astro-mermaid` integration, registered before Starlight so that Expressive Code does not take the ` ```mermaid ` fence. Diagrams render in the browser and follow light/dark (`autoTheme`). The JavaScript loads only on pages with a diagram: 859 kB (224 kB gzip) on the sample page, nothing on the others. The VitePress site has no Mermaid plugin today and shows the fence as code. On disk Mermaid adds about 3.4 MB of chunks.
- **Vue components:** Starlight is Astro. Vue components run as islands through `@astrojs/vue` (`<Counter client:load />`). A `.md` page cannot import components, so such a page becomes `.mdx`, which GitHub no longer renders as plain Markdown. Customizations of the VitePress theme written in Vue (layouts, slots) must be rewritten as Astro component overrides. The agentlens docs use none.
- **Pages outside `src/content/docs`:** a content collection with the `glob` loader (`base: "../docs"`) reads them where they are, as described in [Setup](#setup). Starlight needs a `title` in the front matter, so the loader takes it from the first heading. The pages stay plain Markdown that renders on GitHub as before.

## Build time, output size, JavaScript per page

Measured on one machine (16 cores, Node.js 26.13.1). Builds were cold (output and caches deleted); the time is the wall time of the build command.

|                      | VitePress 1.6.4      | Starlight 0.43.3                               | Starlight without Mermaid |
| -------------------- | -------------------- | ---------------------------------------------- | ------------------------- |
| Build time, 3 runs   | 4.41 / 4.06 / 3.92 s | 4.25 / 3.55 / 3.76 s                           | 3.38 s (1 run)            |
| Output size          | 1.93 MB, 81 files    | 5.18 MB, 146 files                             | 1.82 MB                   |
| of which JavaScript  | 0.62 MB              | 3.93 MB (Pagefind 0.46 MB, Mermaid ≈ 3.4 MB)   | 0.57 MB                   |
| of which CSS / fonts | 0.11 / 0.64 MB       | 0.16 / 0.22 MB (search index 0.76 MB in total) |                           |

JavaScript loaded by a page until the network is idle (desktop, uncompressed and gzip):

| Page                          | VitePress                     | Starlight                      |
| ----------------------------- | ----------------------------- | ------------------------------ |
| Home                          | 6 files, 169 kB (62 kB gzip)  | 4 files, 106 kB (31 kB gzip)   |
| Getting started               | 19 files, 168 kB (61 kB gzip) | 8 files, 111 kB (34 kB gzip)   |
| The analyses                  | 19 files, 168 kB (61 kB gzip) | 8 files, 111 kB (34 kB gzip)   |
| Theme sample (with a diagram) | 20 files, 168 kB (61 kB gzip) | 18 files, 859 kB (224 kB gzip) |

VitePress's file count includes the chunks of linked pages that it prefetches. The search index loads on both sites only when the search opens.

## How it was measured

The screenshots and measurements were taken with `playwright-core` driving the installed Chrome, against `vitepress preview site` and `astro preview`. The browser's color scheme and the theme key of each site (`vitepress-theme-appearance`, `starlight-theme`) were set per shot, and each pair was joined side by side. The internal links were checked by resolving every `href="/…"` of the built HTML against the output folder.
