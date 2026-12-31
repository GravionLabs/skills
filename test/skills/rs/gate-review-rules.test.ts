import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('rust lint set', () => {
  it('the lint set, not the review rules, covers allow, missing reason and panics', () => {
    const lints = read('skills/rs/rs-implementation/templates/workspace-lints.toml');
    for (const lint of [
      'unwrap_used',
      'expect_used',
      'panic',
      'allow_attributes',
      'allow_attributes_without_reason',
    ]) {
      expect(lints).toMatch(new RegExp(`^${lint} = "warn"$`, 'm'));
    }
    const text = read('skills/rs/rs-implementation/SKILL.md');
    expect(text.split('\n').length).toBeLessThanOrEqual(100);
  });
});
