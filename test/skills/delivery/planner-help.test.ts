import * as fs from 'fs';
import * as path from 'path';
import { expectSkillHelp } from '../../helpers/skill-help';

const dir = path.resolve(__dirname, '../../../skills/delivery/planner');

describe('planner help', () => {
  it('follows the help convention', () => {
    expectSkillHelp(dir);
  });

  it('keeps SKILL.md within 100 lines', () => {
    const lines = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8').trimEnd().split('\n');
    expect(lines.length).toBeLessThanOrEqual(100);
  });
});
