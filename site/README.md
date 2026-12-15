# site

The GravionLabs skills documentation site, built with [Astro Starlight](https://starlight.astro.build)
and the shared theme `@gravionlabs/helix-starlight` ([ADR 0024](../docs/adr/0024-the-pages-sites-move-from-vitepress-to-astro-starlight-with-a-shared-theme.md)).
`site/` is the Pages source: every markdown file in it is a page, read in place (`src/lib/pages.mts`),
except this README, `tests/`, `node_modules/` and `dist/`. `docs/` is internal (ADRs, spikes) and not
published; a page that links there gets a GitHub URL.

## Writing pages

- A page needs no front matter: its first `# ` heading is the title. A page is built to the address of
  its file (`usage/statusline.md` is `/usage/statusline`).
- Link other pages by their relative `.md` path, as on GitHub.
- Callouts are GitHub alerts (`> [!TIP]`). Mermaid blocks render as diagrams; a click zooms one.
- Raw HTML is shown as text, so placeholders such as `<issue>` stay visible.
- Heading anchors keep the VitePress form (`## 7. Close` is `#_7-close`), so that old links work.

## Home page

The home page (`/`) is `site/index.md`, a `template: splash` page: a hero with four actions and a row
of feature cards, all in its front matter (`vpHero`, `hero.actions`, `features`). It has no body and
`editUrl: false`.

## Commands

```powershell
pnpm install
pnpm run generate            # writes site/skill-list.md, which the sidebar links to
pnpm --filter site dev       # live preview at http://localhost:4321
pnpm --filter site build     # static build to site/dist; a broken internal link fails it
pnpm --filter site preview   # serve the build
pnpm --filter site test      # config, sidebar, link and anchor tests
```

`SITE_BASE` sets the base path (default `/`); the GitHub Pages workflow sets `/skills/`:

```powershell
$env:SITE_BASE = '/skills/'; pnpm --filter site build
```

The sidebar is the list in `src/lib/sidebar.mts`; a test fails when a `site/**/*.md` page is in no
group.
