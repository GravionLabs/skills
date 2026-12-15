import { describe, expect, it } from 'vitest';
import { anchorOf, remarkAnchors } from '../src/lib/anchors.mts';
import type { MarkdownNode } from '../src/lib/repo-links.mts';

describe('anchorOf', () => {
  it('writes the anchors VitePress wrote, which links to the site use', () => {
    expect(anchorOf('Keep release/next after the merge')).toBe('keep-release-next-after-the-merge');
    expect(anchorOf('7. Close the milestone')).toBe('_7-close-the-milestone');
    expect(anchorOf('Über `deliver.review` (agents)')).toBe('uber-deliver-review-agents');
    expect(anchorOf('“Quoted” <name>?')).toBe('quoted-name');
  });
});

describe('remarkAnchors', () => {
  const heading = (...children: MarkdownNode[]) => ({ type: 'heading', depth: 2, children });
  const ids = (tree: MarkdownNode) =>
    (tree.children ?? []).map(
      (n) => (n as { data?: { hProperties?: { id?: string } } }).data?.hProperties?.id,
    );

  it('gives every heading its anchor, from text and code, and numbers a repeated one', () => {
    const tree: MarkdownNode = {
      type: 'root',
      children: [
        heading({ type: 'text', value: 'The ' }, { type: 'inlineCode', value: 'gate' }),
        heading({ type: 'link', url: 'x', children: [{ type: 'text', value: 'The gate' }] }),
        heading({ type: 'text', value: 'The gate' }, { type: 'html', value: '<!-- x -->' }),
      ],
    };
    remarkAnchors()(tree);
    expect(ids(tree)).toEqual(['the-gate', 'the-gate-1', 'the-gate-2']);
  });
});

describe('anchorOf with a backslash', () => {
  it('replaces it like the other special characters', () => {
    expect(anchorOf(String.raw`a\b`)).toBe('a-b');
  });
});
