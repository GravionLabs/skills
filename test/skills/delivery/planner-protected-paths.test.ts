import * as fs from 'fs';
import * as path from 'path';

const pk = path.resolve(__dirname, '../../../skills');
const read = (p: string) => fs.readFileSync(path.join(pk, p), 'utf-8');

describe('planner protected paths (#752)', () => {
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

  it('the slicing rules name the config key and the shared file, not a copy', () => {
    const section = slicing.split('## Protected paths')[1];
    expect(section).toContain('deliver.protectedPaths');
    expect(section).toContain('protected-paths.json');
    for (const entry of list) expect(section).not.toContain(`\`${entry}\``);
  });

  it('the slicing rules cut a workflow change into its own PBI without a label', () => {
    const section = slicing.split('## Protected paths')[1]!.split('## The label')[0]!;
    expect(section).toMatch(/\.github\/workflows\/` is still cut into its own PBI/);
    expect(section).toMatch(/no `interactive` label/);
    expect(section).toMatch(/`blocked_by` only when it needs the change/);
  });

  it('interactive has one definition in slicing.md and the github-issue label table', () => {
    const words =
      'The label `interactive` marks work that needs a person while it is done: a portal or store, secrets, a device test. The loop skips it;';
    expect(slicing).toContain(words);
    expect(read('github/github-issue/SKILL.md')).toContain(words);
    expect(slicing).toContain('/deliver <nr>');
  });

  it('SKILL.md points to the section and the schema allows labels', () => {
    expect(read('delivery/planner/SKILL.md')).toContain('## Protected paths');
    const schema = JSON.parse(read('delivery/planner/schema/plan.schema.json'));
    expect(JSON.stringify(schema)).toContain('"labels"');
  });
});
