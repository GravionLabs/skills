import * as fs from 'fs';
import * as path from 'path';

const packages = path.resolve(__dirname, '../../../skills');
const read = (rel: string) => fs.readFileSync(path.join(packages, rel), 'utf-8');
const description = (rel: string) => {
  const fm = /^---\n([\s\S]*?)\n---/.exec(read(rel))![1];
  return /^description: (.*)$/m.exec(fm)![1];
};

describe('ts skill facts (#772)', () => {
  it('ts-implementation: .js import extension only for NodeNext/Node16', () => {
    const t = read('ts/ts-implementation/SKILL.md');
    expect(t).toMatch(/`\.js` extension[^\n]*only when `moduleResolution` is `NodeNext`\/`Node16`/);
    expect(t).toContain('`bundler`');
  });
});

describe('descriptions carry a "Use" trigger (#772)', () => {
  it.each(['rust/rust-implementation', 'py/py-create-project', 'ts/ts-create-project'])(
    '%s',
    (dir) => {
      expect(description(`${dir}/SKILL.md`)).toMatch(/\bUse\b/);
    },
  );
});
