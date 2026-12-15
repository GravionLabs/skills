import { describe, expect, it } from 'vitest';
import {
  type MarkdownNode,
  type RepoFiles,
  isSitePage,
  remarkRepoLinks,
  repoLink,
  siteLink,
} from '../src/lib/repo-links.mts';

/** A repository with these files and folders (a path ending in `/` is a folder). */
const files = (...paths: string[]): RepoFiles => ({
  kind: (p) => (paths.includes(p) ? 'file' : paths.includes(`${p}/`) ? 'directory' : null),
});
const repo = files(
  'README.md',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'site/usage/install.md',
  'site/concepts/agent-frontmatter.md',
  'packages/shared/',
  'packages/shared/apm.yml',
  'packages/shared/.apm/skills/implementation/SKILL.md',
  '.github/workflows/ci.yml',
  '.github/skills/check-prerequisites/',
  'scripts/check-manifests.mjs',
  'src/generators/',
  'site/usage/',
  'site/README.md',
  'site/tests/fixture.md',
  'docs/adr/0001-agent-progress-events.md',
  'docs/spikes/deliver.md',
  'docs/adr/',
  '/',
);
const GH = 'https://github.com/GravionLabs/skills';

describe('isSitePage', () => {
  it('is every markdown file under docs', () => {
    expect(isSitePage('site/usage/install.md')).toBe(true);
    expect(isSitePage('site/skill-list.md')).toBe(true);
  });
  it('is nothing else: not the README, tests or packages of site/, not docs/', () => {
    expect(isSitePage('site/README.md')).toBe(false);
    expect(isSitePage('site/tests/fixture.md')).toBe(false);
    expect(isSitePage('site/node_modules/astro/README.md')).toBe(false);
    expect(isSitePage('docs/adr/0001-agent-progress-events.md')).toBe(false);
    expect(isSitePage('docs/spikes/deliver.md')).toBe(false);
    expect(isSitePage('README.md')).toBe(false);
    expect(isSitePage('packages/shared/apm.yml')).toBe(false);
    expect(isSitePage('docs/images/x.png')).toBe(false);
  });
});

describe('repoLink from a page in site/', () => {
  const link = (href: string, page = 'concepts/agent-frontmatter.md') => repoLink(href, page, repo);

  it('leaves links between site pages, external links, anchors and mail alone', () => {
    expect(link('../usage/install.md')).toBe('../usage/install.md');
    expect(link('../usage/install.md#x')).toBe('../usage/install.md#x');
    expect(link('https://example.org/x')).toBe('https://example.org/x');
    expect(link('//example.org/x')).toBe('//example.org/x');
    expect(link('#top')).toBe('#top');
    expect(link('/usage/install')).toBe('/usage/install');
    expect(link('mailto:a@b.c')).toBe('mailto:a@b.c');
  });

  it('sends ../README.md and root files to GitHub as blobs', () => {
    expect(link('../../README.md', 'usage/install.md')).toBe(`${GH}/blob/main/README.md`);
    expect(link('../README.md', 'self.md')).toBe(`${GH}/blob/main/README.md`);
    expect(link('../../AGENTS.md')).toBe(`${GH}/blob/main/AGENTS.md`);
    expect(link('../../CONTRIBUTING.md#rename')).toBe(`${GH}/blob/main/CONTRIBUTING.md#rename`);
  });

  it('sends packages, .github, scripts and src files to GitHub as blobs', () => {
    expect(link('../../packages/shared/apm.yml')).toBe(`${GH}/blob/main/packages/shared/apm.yml`);
    expect(link('../packages/shared/.apm/skills/implementation/SKILL.md', 'x.md')).toBe(
      `${GH}/blob/main/packages/shared/.apm/skills/implementation/SKILL.md`,
    );
    expect(link('../../.github/workflows/ci.yml')).toBe(`${GH}/blob/main/.github/workflows/ci.yml`);
    expect(link('../../scripts/check-manifests.mjs')).toBe(
      `${GH}/blob/main/scripts/check-manifests.mjs`,
    );
  });

  it('sends a folder to GitHub as a tree, with or without trailing slash', () => {
    expect(link('../../packages/shared')).toBe(`${GH}/tree/main/packages/shared`);
    expect(link('../../src/generators/')).toBe(`${GH}/tree/main/src/generators`);
    expect(link('../../.github/skills/check-prerequisites')).toBe(
      `${GH}/tree/main/.github/skills/check-prerequisites`,
    );
  });

  it('keeps a query string on a link', () => {
    expect(link('../../AGENTS.md?plain=1')).toBe(`${GH}/blob/main/AGENTS.md?plain=1`);
    expect(link('../usage/install.md?x=1')).toBe('../usage/install.md?x=1');
  });

  it('leaves ./-prefixed links between site pages alone and resolves ./ to GitHub', () => {
    expect(link('./agent-frontmatter.md', 'concepts/agent-frontmatter.md')).toBe(
      './agent-frontmatter.md',
    );
    expect(link('./../../AGENTS.md')).toBe(`${GH}/blob/main/AGENTS.md`);
  });

  it('sends the repository root to GitHub as a tree and never goes above it', () => {
    expect(link('../../')).toBe(`${GH}/tree/main`);
    expect(link('../../..')).toBe('../../..');
    expect(link('../../../')).toBe('../../../');
  });

  it('sends the internal ADRs and spikes of docs/ to GitHub, never as site pages', () => {
    expect(link('../../docs/adr/0001-agent-progress-events.md')).toBe(
      `${GH}/blob/main/docs/adr/0001-agent-progress-events.md`,
    );
    expect(link('../docs/spikes/deliver.md#a', 'overview.md')).toBe(
      `${GH}/blob/main/docs/spikes/deliver.md#a`,
    );
    expect(link('../../docs/adr/')).toBe(`${GH}/tree/main/docs/adr`);
  });

  it('sends the README of site/ to GitHub, since it is no page', () => {
    expect(link('../README.md')).toBe(`${GH}/blob/main/site/README.md`);
  });

  it('leaves a link to something that is not there, so the dead-link check can say so', () => {
    expect(link('nowhere.md')).toBe('nowhere.md');
    expect(link('../../../outside.md')).toBe('../../../outside.md');
  });
});

describe('siteLink', () => {
  const link = (href: string, page = 'concepts/agent-frontmatter.md', base = '/skills/') =>
    siteLink(href, page, repo, base);

  it('turns a link to a page into its route below the base', () => {
    expect(link('../usage/install.md#a')).toBe('/skills/usage/install#a');
    expect(link('agent-frontmatter.md?x=1')).toBe('/skills/concepts/agent-frontmatter?x=1');
    expect(link('site/usage/install.md', 'index.md')).toBe('site/usage/install.md');
    expect(link('usage/install.md', 'index.md', '/')).toBe('/usage/install');
  });

  it('puts the base in front of a root link, once', () => {
    expect(link('/skill-list')).toBe('/skills/skill-list');
    expect(link('/skills/skill-list')).toBe('/skills/skill-list');
    expect(link('/skill-list', 'index.md', '/')).toBe('/skill-list');
    expect(link('//example.org/x')).toBe('//example.org/x');
  });

  it('keeps the links of repoLink and those that lead nowhere', () => {
    expect(link('../../AGENTS.md')).toBe(`${GH}/blob/main/AGENTS.md`);
    expect(link('#top')).toBe('#top');
    expect(link('https://example.org/x.md')).toBe('https://example.org/x.md');
    expect(link('nowhere.md')).toBe('nowhere.md');
  });
});

describe('remarkRepoLinks', () => {
  const plugin = remarkRepoLinks({ repoRoot: '/repo', base: '/skills/', files: repo });
  const run = (tree: MarkdownNode, path = '/repo/site/concepts/agent-frontmatter.md') => {
    plugin(tree, { path });
    return tree;
  };

  it('rewrites nested links and reference targets, and not images', () => {
    const tree = run({
      type: 'root',
      children: [
        { type: 'paragraph', children: [{ type: 'link', url: '../usage/install.md' }] },
        { type: 'definition', url: '../../AGENTS.md' },
        { type: 'image', url: '../images/x.png' },
      ],
    });
    expect(tree.children?.[0]?.children?.[0]?.url).toBe('/skills/usage/install');
    expect(tree.children?.[1]?.url).toBe(`${GH}/blob/main/AGENTS.md`);
    expect(tree.children?.[2]?.url).toBe('../images/x.png');
  });

  it('drops the first title heading, which Starlight renders itself', () => {
    const tree = run({
      type: 'root',
      children: [
        { type: 'heading', depth: 1 },
        { type: 'heading', depth: 2 },
      ],
    });
    expect(tree.children?.map((n) => n.depth)).toEqual([2]);
  });

  it('shows placeholders such as <issue> as text and keeps comments', () => {
    const tree = run({
      type: 'root',
      children: [
        { type: 'paragraph', children: [{ type: 'html', value: '<issue>' }] },
        { type: 'html', value: '<name>' },
        { type: 'html', value: '<!-- AUTO:start version -->' },
      ],
    });
    expect(tree.children?.[0]?.children).toEqual([{ type: 'text', value: '<issue>' }]);
    expect(tree.children?.[1]).toEqual({
      type: 'paragraph',
      children: [{ type: 'text', value: '<name>' }],
    });
    expect(tree.children?.[2]?.type).toBe('html');
  });

  it('gives the link check the address of the page and the hero links with the base', () => {
    const frontmatter: Record<string, unknown> = { hero: { actions: [{ link: '/overview' }] } };
    plugin({ type: 'root' }, { path: '/repo/site/index.md', data: { astro: { frontmatter } } });
    expect(frontmatter).toEqual({
      slug: '/',
      hero: { actions: [{ link: '/skills/overview' }] },
    });
  });

  it('leaves a file outside site/ alone', () => {
    const tree = run({ type: 'root', children: [{ type: 'heading', depth: 1 }] }, '/repo/x.md');
    expect(tree.children).toHaveLength(1);
  });
});
