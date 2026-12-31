import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { groupSkills } from '../../helpers/marketplace';
import { expectSkillHelp } from '../../helpers/skill-help';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/delivery/handoff');
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
const template = fs.readFileSync(path.join(dir, 'references/template.md'), 'utf-8');

describe('handoff skill', () => {
  it('follows the help convention', () => {
    expectSkillHelp(dir);
  });

  it('is user-invoked and within 100 lines', () => {
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(skill)?.[1] ?? '';
    expect(/^disable-model-invocation: true$/m.test(frontmatter)).toBe(true);
    expect(/^ {2}opencode\/autoinvoke: 'false'$/m.test(frontmatter)).toBe(true);
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });

  it('template has the six sections in order', () => {
    const names = ['Goal', 'State', 'Next steps', 'Open decisions', 'Suggested skills', 'Pointers'];
    const at = names.map((n) => template.indexOf(`## ${n}`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it.skipIf(process.platform === 'win32')(
    'records the working directory on a line the session-start hook matches',
    () => {
      const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-')));
      const hook = path.join(root, 'skills/statusline/context-statusline/scripts/handoff-offer.sh');
      const filled = template
        .split('```markdown\n')[1]
        .split('```\n')[0]
        .replace(/^Directory: <[^>]+>$/m, `Directory: ${tmp}`);
      const file = path.join(tmp, 'handoff-2026-01-01-t.md');
      fs.writeFileSync(file, filled);
      const r = spawnSync('bash', [hook], {
        input: JSON.stringify({ cwd: tmp, source: 'new' }),
        encoding: 'utf8',
        env: { ...process.env, TMPDIR: tmp },
      });
      const offered = fs.existsSync(`${file}.offered`);
      fs.rmSync(tmp, { recursive: true, force: true });
      expect(r.status).toBe(0);
      expect(offered).toBe(true);
    },
  );

  it('is listed in the marketplace, groups.json and README', () => {
    const groups = JSON.parse(
      fs.readFileSync(
        path.join(root, 'skills/delivery/skills-manage/scripts/groups.json'),
        'utf-8',
      ),
    ) as Record<string, string[]>;
    expect(groupSkills('delivery').includes('handoff')).toBe(true);
    expect(groups.delivery.includes('handoff')).toBe(true);
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf-8')).toContain('`handoff`');
  });
});
