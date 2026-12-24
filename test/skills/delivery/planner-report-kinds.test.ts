// `planner refine --check` knows the kinds research and review (#1985): their list asks for no `Touches:`.
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../../skills');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

/** The list points of one `## ` section. */
const points = (doc: string, heading: string) =>
  (doc.split(`\n## ${heading}\n`)[1] ?? '')
    .split('\n## ')[0]
    .split('\n')
    .filter((line) => line.startsWith('- '));

describe('planner readiness of research and review issues', () => {
  const ready = read('delivery/planner/references/ready.md');
  const list = points(ready, 'Research and review');

  it('has a list of its own that requires the sections of the templates and no Touches line', () => {
    expect(list.some((p) => p.includes('Touches'))).toBe(false);
    for (const kind of ['research', 'review']) {
      const template = read(`github/prepare-issue/templates/${kind}.md`);
      const headings = [...template.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
      const asked = list.join('\n');
      expect(headings.filter((h) => h !== 'Limit of cost' && !asked.includes(`## ${h}`))).toEqual(
        [],
      );
    }
    expect(list.some((p) => p.includes('Cost limit:'))).toBe(true);
  });

  it.each(['check.md', 'refine.md'])('%s sends both labels to that list', (file) => {
    const text = read(`delivery/planner/references/${file}`);
    for (const term of ['flow:research', 'flow:review', '## Research and review']) {
      expect(text.indexOf(term)).toBeGreaterThan(-1);
    }
  });
});
