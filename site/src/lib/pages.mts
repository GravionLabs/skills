// The pages stay where they are (markdown files of `site/`, outside `src/content/docs`): which files
// are pages, and what Starlight needs to know about one without front matter.

/** The glob of the content collection, relative to `site/`: every markdown file is a page, except these. */
export const PAGE_PATTERN = ['**/*.md', '!README.md', '!node_modules/**', '!tests/**', '!dist/**'];

/** The id of a page (`usage/statusline`); `index.md` is the home page. */
export function pageId(entry: string): string {
  return entry.replace(/\.md$/, '');
}

/** The address of a page below the base: `/usage/statusline`, `/` for the home page. */
export function routeOf(entry: string): string {
  const id = pageId(entry);
  return id === 'index' ? '/' : `/${id}`;
}

/** The first `# ` heading of a page without its Markdown markup, which is the title of the page. */
export function titleOf(markdown: string): string | undefined {
  const heading = /^# (.+)$/m.exec(markdown)?.[1];
  return heading
    ?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/[`*]/g, '')
    .trim();
}
