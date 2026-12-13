# ADR 0024: The Pages sites move from VitePress to Astro Starlight with a shared theme

- Status: Accepted
- Date: 2026-12-12
- Issues: #1677 (Feature #1675), #1676, #1694

## Context

The GitHub Pages sites of GravionLabs are built with VitePress: the `github-pages` skill scaffolds them and the workflow `vitepress-pages.yml` of GravionLabs/ci builds and deploys them. VitePress 1.6.4, the latest stable release, asks for Vite 5, which gets no security fixes. A site therefore overrides `vite@^5` to Vite 6 (#1292), a version that VitePress 1 does not declare.

The spike of #1676 built the agentlens documentation on Starlight 0.43.3 with a theme draft that copies the VitePress default theme: [spike report](../spikes/starlight-vitepress-theme.md). Figures below come from that report unless they name another source. It covers one site.

| Criterion                  | Stay on VitePress                                                                                    | Move to Astro Starlight                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Look                       | the look wanted, unchanged                                                                           | close to VitePress at desktop width in light and dark; the draft's header is broken at narrow width; every page loads in full (no single-page app) |
| Maintenance                | default theme, little own code                                                                       | a theme package of our own: 4 overridden components and CSS on internal class names of Starlight, both can break on a 0.x minor update             |
| Security (vite advisories) | stable VitePress stays on Vite 5 (`vite ^5.4.14`); the Vite 6 override is needed in every site       | Astro 7.5.1 asks for `vite ^8.4.2` (npm registry, 2026-12-12): no override for the site build                                                      |
| Migration effort           | none                                                                                                 | theme work, the Vue parts rewritten, `pages.yml`, the `github-pages` template, one migration per site; only the theme gap is estimated             |
| Risk                       | the override leaves the versions VitePress supports; an advisory without a Vite 6 fix has no way out | theme breakage on updates; other sites may need things the agentlens docs do not (they use no Vue component)                                       |

Build time is about the same. On content pages Starlight loads about 35 % less JavaScript; a page with a Mermaid diagram loads far more (859 kB, 224 kB gzip).

## Decision

The owner decided on 2026-12-12, after the spike report.

1. **The Pages sites move from VitePress to Astro Starlight** with one shared GravionLabs theme.
2. **The theme package lives in GravionLabs/helix** as `@gravionlabs/helix-starlight` and is published to npm with the other helix packages.
3. **The mobile bar and the search dialog stay Starlight's** (differences 8 and 10 of the spike report).
4. **Vue components of the sites are rewritten as Astro components.**
5. **The follow-up is planned under [Objective #1694](https://github.com/GravionLabs/skills/issues/1694):** the theme package in GravionLabs/helix, `pages.yml` in GravionLabs/ci, the `github-pages` template in this repository and one migration per site. Removing `vitepress-pages.yml` from GravionLabs/ci is later work.

This record changes no site, workflow or skill.

## Consequences

- A migrated site no longer depends on `vitepress` and needs no Vite override for its build. An override that another tool needs is not affected.
- The theme package pins the Starlight version; a Starlight update is made and checked there once for all sites.
- With differences 8 and 10 accepted, about 7 to 9 h of the spike's 12 to 17 h of theme work are left. That includes the broken narrow header and the missing menu on the home page (difference 14), which the theme must fix with one more override.
- Full page loads between pages (difference 12) are accepted.
- Starlight does not check links by default: a site needs `starlight-links-validator` to keep a dead link failing the build.
- A site's own VitePress parts (Markdown plugins, theme code, Mermaid plugin) are ported one by one. A page that imports a component becomes `.mdx`, which GitHub does not render as plain Markdown.
- Both workflows of GravionLabs/ci exist side by side until the last site has moved.

## Alternatives

- **Stay on VitePress with the Vite 6 override.** No work and no change of look. Rejected by the owner: the sites stay on a toolchain whose stable release declares only a Vite line without security fixes.
