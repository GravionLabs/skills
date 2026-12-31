import * as fs from 'node:fs';
import * as path from 'node:path';

const skill = path.resolve(__dirname, '../../../skills/shared/ratchet');

describe('ratchet native baselines reference', () => {
  it('ships the reference', () => {
    expect(fs.existsSync(path.join(skill, 'references/native-baselines.md'))).toBe(true);
  });

  it('keeps SKILL.md within 100 lines', () => {
    const md = fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
    expect(md.split('\n').length).toBeLessThanOrEqual(100);
  });
});
