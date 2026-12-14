---
name: github-pages
description: 'Set up a public GitHub Pages site in site/ (Astro Starlight, built and deployed by a GravionLabs/ci workflow). Use for "/github-pages init", "publish a site", "set up GitHub Pages".'
---

Sets up `site/` as the only GitHub Pages source. Prerequisites: `gh` authenticated with admin rights on the repository, repo root, Node.js.

`help` (or `--help`, `-h`): print `references/help.md` unchanged, nothing else.

Usage: `/github-pages init [--package-manager npm|pnpm]` (default: `pnpm` when a `pnpm-lock.yaml` exists, else `npm`).

## The rule: site/ is published, docs/ is not

- `site/` is the only Pages source. `docs/` (ADRs, internal planning specs) is never published: nothing from `docs/adr` or internal specs is copied into `site/`, at most linked.
- Repository files that belong on the site are included at build time, never copied: an import in an `.mdx` page of `site/` ([references/starlight.md](references/starlight.md), also before adding pages from outside `site/`).
- Dead links fail the build (`starlight-links-validator` in `astro.config.mjs`).

## init

1. Show what will happen first:

```powershell
pwsh scripts/Initialize-GithubPages.ps1 -DryRun [-PackageManager pnpm]
```

2. After approval run it without `-DryRun`. The script:
   - copies `templates/site/` to `site/`, an Astro Starlight site: `package.json` (astro, `@astrojs/starlight`, `@gravionlabs/helix-starlight` pinned on its own, apart from app helix packages; scripts `dev`, `build`, `preview`, `test`), `astro.config.mjs` (`base` from `SITE_BASE`, default `/`; brand color and logo are placeholders), `src/` (pages in `src/content/docs/`), `public/favicon.svg`, `tests/` (config test), `.gitignore`, and with pnpm `pnpm-workspace.yaml`;
   - copies `templates/workflows/pages.yml` to `.github/workflows/pages.yml` (calls `GravionLabs/ci/.github/workflows/pages.yml@v1`, inputs `site-path`, `package-manager`, `pre-build`, `deploy`);
   - sets the Pages source to "GitHub Actions" (`POST repos/{owner}/{repo}/pages -f build_type=workflow`, `PUT` when Pages exists) and prints `pages source: workflow (set|unchanged)`.
3. Existing files are never overwritten (each is reported `skipped`); a present `site/` is reported and skipped as a whole. Re-running is safe.
4. Tell the user: install the site dependencies (`cd site && npm install` or `pnpm install`), run `npm test` and `npm run build` (or `pnpm …`) in `site/`, replace the placeholders (title, brand color, logo, favicon), then commit with the lockfile. The workflow reads `.nvmrc` at the repository root (Node 22.12 or newer) and, with pnpm, `packageManager` in `site/package.json`.

## Out of scope

Moving an existing `docs/` to `site/` is not done here; ask first and keep ADRs and planning specs out of `site/`.

Deploy switch: the `deploy` input of the workflow (default `true`); set `deploy: false` in `pages.yml` to build without publishing. No repository variable.
