import * as fs from 'fs';
import * as path from 'path';
import { expectSkillHelp } from '../../helpers/skill-help';

const SKILL = path.resolve(__dirname, '../../../skills/statusline/context-statusline');

describe('context-statusline help', () => {
  it('follows the help convention', () => {
    expectSkillHelp(SKILL);
  });

  it('is mentioned in the docs page', () => {
    const doc = fs.readFileSync(
      path.resolve(__dirname, '../../../site/usage/statusline.md'),
      'utf8',
    );
    expect(doc).toContain('/context-statusline help');
  });
});
