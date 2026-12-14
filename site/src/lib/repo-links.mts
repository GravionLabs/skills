import { existsSync, statSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { routeOf } from './pages.mts';

/** Where the repository is, for links to files that are not pages of the site. */
export const REPO_URL = 'https://github.com/GravionLabs/skills';
export const REPO_BRANCH = 'main';

/** What under `site/` is not a page (the negations of `PAGE_PATTERN`). */
const NOT_PAGES = /^site\/(README\.md$|tests\/|node_modules\/)/;

/**
 * The pages of the site, as paths in the repository: every markdown file under `site/` except its
 * README, tests and packages. `docs/` (ADRs, spikes) is internal: a link there goes to GitHub.
 */
export function isSitePage(repoPath: string): boolean {
  return repoPath.startsWith('site/') && repoPath.endsWith('.md') && !NOT_PAGES.test(repoPath);
}

/** What a link needs to know about the files of the repository; replaced in tests. */
export interface RepoFiles {
  /** `file`, `directory`, or null when there is nothing at that path of the repository. */
  kind(repoPath: string): 'file' | 'directory' | null;
}

/** The files of this repository on disk (`repoRoot` is its top folder). */
export function repoFilesOnDisk(repoRoot: string): RepoFiles {
  return {
    kind(repoPath) {
      const full = resolve(repoRoot, repoPath);
      if (!existsSync(full)) return null;
      return statSync(full).isDirectory() ? 'directory' : 'file';
    },
  };
}

/** Not a path of the repository: another site, an anchor, or an absolute address on this site. */
const EXTERNAL = /^([a-z][a-z0-9+.-]*:|\/|#)/i;

/** The repository path a relative link on page `relativePath` (under `site`) points to, or null. */
function resolveRepoPath(target: string, relativePath: string): string | null {
  const dir = posix.join('site', posix.dirname(relativePath));
  const repoPath = posix.normalize(posix.join(dir, target));
  if (repoPath === '..' || repoPath.startsWith('../')) return null;
  const trimmed = repoPath.replace(/\/$/, '');
  return trimmed === '.' ? '' : trimmed;
}

/**
 * The address a link of a page should have. A link to another page of the site stays as it is. A link
 * to anything else in the repository (skills, AGENTS.md, scripts, ...) becomes a link to GitHub,
 * because the site does not contain it. `relativePath` is the page, relative to the `site` folder
 * (`usage/x.md`).
 */
export function repoLink(href: string, relativePath: string, files: RepoFiles): string {
  if (EXTERNAL.test(href)) return href;
  const [target, ...rest] = href.split(/(?=[?#])/);
  if (!target) return href;
  const suffix = rest.join('');
  const repoPath = resolveRepoPath(target, relativePath);
  if (repoPath === null) return href;
  const kind = files.kind(repoPath);
  if (!kind) return href;
  if (isSitePage(repoPath)) return href;
  const base = `${REPO_URL}/${kind === 'directory' ? 'tree' : 'blob'}/${REPO_BRANCH}`;
  return `${base}${repoPath ? `/${repoPath}` : ''}${suffix}`;
}

/**
 * The address of a link on the built site. Starlight does not resolve `.md` links, so this does:
 * {@link repoLink} first, then a link to a page becomes its route below `base` (`model.md` on
 * `delivery/x.md` gives `<base>/delivery/model`). A root link (`/skill-list`) gets `base`. A link
 * that leads nowhere stays as it is, so the link check fails the build.
 */
export function siteLink(href: string, page: string, files: RepoFiles, base: string): string {
  const prefix = base.replace(/\/$/, '');
  if (href.startsWith('/') && !href.startsWith('//')) {
    return href.startsWith(`${prefix}/`) ? href : `${prefix}${href}`;
  }
  const out = repoLink(href, page, files);
  if (EXTERNAL.test(out)) return out;
  const [target = '', ...rest] = out.split(/(?=[?#])/);
  if (!target.endsWith('.md')) return out;
  const repoPath = posix.normalize(posix.join('site', posix.dirname(page), target));
  if (!isSitePage(repoPath) || !files.kind(repoPath)) return out;
  return `${prefix}${routeOf(repoPath.slice('site/'.length))}${rest.join('')}`;
}

/** The parts of the Markdown tree (mdast) that the plugin reads and changes. */
export interface MarkdownNode {
  type: string;
  depth?: number;
  url?: string;
  value?: string;
  children?: MarkdownNode[];
}

/** The parts of the file (vfile) that the plugin reads and changes. */
export interface MarkdownFile {
  path?: string;
  data?: { astro?: { frontmatter?: Record<string, unknown> } };
}

export interface RepoLinksOptions {
  /** The top folder of the repository; the pages are below its `site`. */
  repoRoot: string;
  /** The `base` of the site. */
  base: string;
  files?: RepoFiles;
}

/**
 * The pages write placeholders such as <issue> or <name> as plain text; as raw HTML the browser
 * would drop them. So raw HTML is shown as text, except comments (marker comments of generators).
 */
function htmlAsText(node: MarkdownNode, parent: MarkdownNode): void {
  if (node.type !== 'html' || node.value?.trimStart().startsWith('<!--')) return;
  node.type = 'text';
  // A block of HTML stands where a paragraph would: without one its text has no element around it.
  if (parent.type === 'root' || parent.type === 'listItem' || parent.type === 'blockquote') {
    node.children = [{ type: 'text', value: node.value ?? '' }];
    node.type = 'paragraph';
    delete node.value;
  }
}

function walk(node: MarkdownNode, visit: (child: MarkdownNode, parent: MarkdownNode) => void) {
  for (const child of node.children ?? []) {
    walk(child, visit);
    visit(child, node);
  }
}

/**
 * What starlight-links-validator reads from the front matter of a rendered page (the page itself is
 * made from the data of the content collection, which this does not change): `slug`, because it
 * takes the address of a page from its place below `src/content/docs` and these pages are elsewhere,
 * and the hero links with `base`, which the hero adds only when it renders.
 */
function prepareForLinkCheck(
  frontmatter: Record<string, unknown>,
  page: string,
  base: string,
): void {
  frontmatter['slug'] = routeOf(page).slice(1) || '/';
  const hero = frontmatter['hero'] as { actions?: { link: string }[] } | undefined;
  if (!hero?.actions) return;
  const prefix = base.replace(/\/$/, '');
  const actions = hero.actions.map((action) =>
    action.link.startsWith('/') ? { ...action, link: `${prefix}${action.link}` } : action,
  );
  frontmatter['hero'] = { ...hero, actions };
}

/**
 * The remark plugin of the site: every link of a page goes through {@link siteLink}, raw HTML is
 * shown as text, and the first `# ` heading is dropped, because Starlight renders the title itself.
 */
export function remarkRepoLinks({ repoRoot, base, files }: RepoLinksOptions) {
  const repo = files ?? repoFilesOnDisk(repoRoot);
  const site = resolve(repoRoot, 'site');
  return (tree: MarkdownNode, file: MarkdownFile) => {
    if (!file.path) return;
    const page = relative(site, file.path).replaceAll('\\', '/');
    if (page.startsWith('../')) return;
    const frontmatter = file.data?.astro?.frontmatter;
    if (frontmatter) prepareForLinkCheck(frontmatter, page, base);
    const children = tree.children ?? [];
    const title = children.findIndex((node) => node.type === 'heading' && node.depth === 1);
    if (title !== -1) children.splice(title, 1);
    walk(tree, (node, parent) => {
      // `definition` is the target of a reference link (`[text][name]`).
      if ((node.type === 'link' || node.type === 'definition') && node.url) {
        node.url = siteLink(node.url, page, repo, base);
      }
      htmlAsText(node, parent);
    });
  };
}
