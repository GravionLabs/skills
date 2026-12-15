// The documentation site of the skills: Astro Starlight with the Helix theme, reading the markdown
// files of `site/` in place (docs/adr/0024). `docs/` keeps the internal ADRs and spikes, no pages.
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import helixStarlight from '@gravionlabs/helix-starlight';
import { remarkGithubAlerts } from '@gravionlabs/helix-starlight/remark';
import { defineConfig } from 'astro/config';
import mermaid from 'astro-mermaid';
import starlightLinksValidator from 'starlight-links-validator';
import { remarkAnchors } from './src/lib/anchors.mts';
import { remarkRepoLinks, REPO_URL } from './src/lib/repo-links.mts';
import { sidebar } from './src/lib/sidebar.mts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
// `/<repository>/` on GitHub Pages; the workflow sets SITE_BASE.
const base = process.env['SITE_BASE'] ?? '/';
const prefix = base.replace(/\/$/, '');

export default defineConfig({
  base,
  // `overview.md` is built as `overview.html` and published as `/overview`. Not `format: 'file'`:
  // with it Starlight writes `.html` into every link.
  build: { format: 'preserve' },
  trailingSlash: 'never',
  markdown: {
    // Astro 7 defaults to Sätteri; remark plugins need the unified processor. `smartypants` off:
    // quotes and dashes show as they are written.
    processor: unified({
      smartypants: false,
      remarkPlugins: [[remarkRepoLinks, { repoRoot, base }], remarkGithubAlerts, remarkAnchors],
    }),
  },
  integrations: [
    // Before Starlight, so that Mermaid blocks are not highlighted as code.
    mermaid({ autoTheme: true, enableLog: false }),
    starlight({
      title: 'GravionLabs skills',
      description:
        'Agent skills for Claude Code, OpenCode and GitHub Copilot, installed with npx skills.',
      favicon: '/icon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: REPO_URL }],
      editLink: { baseUrl: `${REPO_URL}/edit/main/site/` },
      sidebar,
      components: { Head: './src/components/Head.astro' },
      customCss: ['./src/styles/diagram-zoom.css'],
      plugins: [
        helixStarlight({
          logo: './public/icon.svg',
          nav: [
            { text: 'Overview', link: '/overview' },
            { text: 'Skills', link: '/skill-list' },
            { text: 'GitHub', link: REPO_URL },
          ],
          footer: 'Released under the MIT License.',
        }),
        // A link that leads nowhere fails the build. The `localhost` addresses are examples of a
        // local run; the home page keeps its trailing slash, which `trailingSlash: 'never'` forbids.
        starlightLinksValidator({ exclude: [`${prefix}/`], errorOnLocalLinks: false }),
      ],
    }),
  ],
});
