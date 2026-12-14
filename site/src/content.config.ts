// The pages stay where they are (`site/*.md`, outside `src/content/docs`): a content collection with
// a `glob` loader reads them in place, so that no address changes.
import { readFileSync } from 'node:fs';
import { docsSchema } from '@astrojs/starlight/schema';
import { helixSchema } from '@gravionlabs/helix-starlight/schema';
import { glob, type Loader } from 'astro/loaders';
import { defineCollection } from 'astro:content';
import { PAGE_PATTERN, pageId, titleOf } from './lib/pages.mts';

const pages = glob({
  base: '.',
  pattern: PAGE_PATTERN,
  generateId: ({ entry }) => pageId(entry),
});

/** The glob loader, with the title taken from the first heading: the pages have no front matter. */
const docs: Loader = {
  name: 'skills-docs',
  load: (context) =>
    pages.load({
      ...context,
      parseData: (props) =>
        context.parseData({
          ...props,
          data: {
            ...props.data,
            title: props.data['title'] ?? titleOf(readFileSync(props.filePath!, 'utf8')),
          },
        }),
    }),
};

export const collections = {
  docs: defineCollection({ loader: docs, schema: docsSchema({ extend: helixSchema }) }),
};
