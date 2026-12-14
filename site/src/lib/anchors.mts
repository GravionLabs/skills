import type { MarkdownNode } from './repo-links.mts';

/** The characters of a heading that become a `-` in its anchor, as VitePress wrote the anchors. */
const SPECIAL = /[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g;

/** The anchor VitePress gave a heading (`## 1. Cut x` is `_1-cut-x`): links to the site use it. */
export function anchorOf(heading: string): string {
  return heading
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(SPECIAL, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

/** The text of a heading: its text and code, without the markup around them. */
function textOf(node: MarkdownNode): string {
  if (node.type === 'html') return node.value?.startsWith('<!--') ? '' : (node.value ?? '');
  return node.value ?? (node.children ?? []).map(textOf).join('');
}

interface Heading extends MarkdownNode {
  data?: { hProperties?: { id?: string } };
}

/** The remark plugin: every heading keeps the anchor it had, a repeated one gets `-1`, `-2`. */
export function remarkAnchors() {
  return (tree: MarkdownNode) => {
    const used = new Set<string>();
    const walk = (node: Heading) => {
      if (node.type === 'heading') {
        const anchor = anchorOf(textOf(node));
        let id = anchor;
        for (let n = 1; used.has(id); n++) id = `${anchor}-${n}`;
        used.add(id);
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id } };
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}
