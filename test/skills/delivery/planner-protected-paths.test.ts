import * as fs from 'fs';
import * as path from 'path';

const pk = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(pk, p), 'utf-8');

describe('protected paths and the planner (#752, #1773)', () => {
  const list: string[] = JSON.parse(read('delivery/deliver/protected-paths.json'));
  const slicing = read('delivery/planner/references/slicing.md');
  const loop = read('delivery/deliver/scripts/deliver-loop-old.mts');

  it('the shared default list holds the guarded paths', () => {
    expect(list).toEqual(
      expect.arrayContaining(['.github/', '.agents/', '.claude/', 'package.json']),
    );
  });

  it('the loop reads the shared file and keeps no second copy', () => {
    expect(loop).toContain("from './protected-paths.mts'");
    expect(read('delivery/deliver/scripts/protected-paths.mts')).toContain(
      '../protected-paths.json',
    );
    // the comparators are keyed by file name (#967, #970, #971), the list itself is not copied
    expect(loop).not.toContain("'Directory.Packages.props'");
  });

  it('interactive has one definition in slicing.md and the github-issue label table', () => {
    const words =
      'The label `interactive` marks work that needs a person while it is done: a portal or store, secrets, a device test. The loop skips it;';
    expect(slicing).toContain(words);
    expect(read('github/github-issue/SKILL.md')).toContain(words);
    expect(slicing).toContain('/deliver <nr>');
  });

  it('the schema allows labels', () => {
    const schema = JSON.parse(read('delivery/planner/schema/plan.schema.json'));
    expect(JSON.stringify(schema)).toContain('"labels"');
  });

  it('the planner names no protected paths (#1773)', () => {
    const planner = path.join(pk, 'delivery/planner');
    const texts = fs
      .readdirSync(planner, { recursive: true, encoding: 'utf-8' })
      .filter((file) => fs.statSync(path.join(planner, file)).isFile())
      .map((file) => [file, read(path.join('delivery/planner', file))]);
    expect(texts.filter(([, text]) => /protected[ -]path/i.test(text!)).map(([f]) => f)).toEqual(
      [],
    );
  });
});
