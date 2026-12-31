import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/shared/prototype');
const read = (f: string): string => fs.readFileSync(path.join(dir, f), 'utf-8');
const skill = read('SKILL.md');

describe('prototype skill', () => {
  it('is within 100 lines and model-invocable', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    expect(skill).not.toContain('disable-model-invocation');
  });

  it('ships both references', () => {
    expect(fs.existsSync(path.join(dir, 'references/logic.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'references/ui.md'))).toBe(true);
  });

  it.each(['Steps', 'Rules', 'When done'])('has the section %s', (heading) => {
    expect(skill).toMatch(new RegExp(`^## ${heading}$`, 'm'));
  });

  it('is registered in marketplace.json, groups.json and the README', () => {
    const market = fs.readFileSync(path.join(root, '.claude-plugin/marketplace.json'), 'utf-8');
    const groups = JSON.parse(
      fs.readFileSync(
        path.join(root, 'skills/delivery/skills-manage/scripts/groups.json'),
        'utf-8',
      ),
    ) as Record<string, string[]>;
    expect(market).toContain('./skills/shared/prototype');
    expect(groups.shared).toContain('prototype');
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf-8')).toContain('`prototype`');
  });
});
