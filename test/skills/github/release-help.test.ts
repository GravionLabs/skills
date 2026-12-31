import * as fs from 'fs';
import * as path from 'path';
import { expectSkillHelp } from '../../helpers/skill-help';

const skillDir = path.resolve(__dirname, '../../../skills/github/github-release');

describe('github-release help', () => {
  it('follows the help convention', () => {
    expectSkillHelp(skillDir);
  });

  it('keeps SKILL.md within 100 lines', () => {
    const lines = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8').split('\n');
    expect(lines.length).toBeLessThanOrEqual(101);
  });
});
