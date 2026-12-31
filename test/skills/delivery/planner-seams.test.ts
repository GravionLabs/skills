import * as fs from 'fs';
import * as path from 'path';

const pk = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(pk, p), 'utf-8');
const dir = 'delivery/planner/references';

describe('planner test seams (#956)', () => {
  it('slicing.md decides the architecture before the seams and the design', () => {
    const heads = read(`${dir}/slicing.md`)
      .split('\n')
      .filter((l) => ['## Architecture', '## Test seams', '## Design'].includes(l));
    expect(heads).toEqual(['## Architecture', '## Test seams', '## Design']);
  });

  it.each([
    'skills/delivery/planner/references/slicing.md',
    '.github/ISSUE_TEMPLATE/pbi.md',
    'site/guides/plan-an-issue.md',
  ])('%s states the Tests line with unit tests first', (file) => {
    const text = fs.readFileSync(path.resolve(pk, '..', file), 'utf-8');
    const formats = new Set(text.match(/Tests: <seam>: <[^>]*>; integration: <[^>]*>, <[^>]*>/g));
    expect([...formats]).toEqual([
      'Tests: <seam>: <behavior its unit tests cover>; integration: <flow>, <what only it can show>',
    ]);
  });

  it.each(['## Which test for what', '## Unit and integration tests'])(
    'the section %s that slicing.md refers to is in test-quality.md',
    (heading) => {
      const quality = read('shared/implementation/references/test-quality.md').split('\n');
      expect(read(`${dir}/slicing.md`).split(`\`${heading}\``).length).toBeGreaterThan(1);
      expect(quality.indexOf(heading)).toBeGreaterThan(-1);
    },
  );
});

describe('planner ADR first slicing (#934)', () => {
  it('slicing.md has an ADR first section', () => {
    const heads = read(`${dir}/slicing.md`)
      .split('\n')
      .filter((l) => l.startsWith('## '));
    expect(heads.find((h) => h === '## ADR first')).toBeDefined();
  });
});
