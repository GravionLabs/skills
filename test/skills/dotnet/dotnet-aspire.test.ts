import * as fs from 'fs';
import * as path from 'path';

const skillDir = path.resolve(__dirname, '../../../skills/dotnet/dotnet-aspire');
const read = (rel: string) => fs.readFileSync(path.join(skillDir, rel), 'utf8');

describe('dotnet-aspire skill', () => {
  const skill = read('SKILL.md');

  it('keeps SKILL.md within 100 lines and the name matches the folder', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    expect(skill).toMatch(/^name: dotnet-aspire$/m);
  });

  it.each(['resources', 'telemetry', 'coexistence'])(
    'has references/%s.md linked from SKILL.md',
    (name) => {
      expect(fs.existsSync(path.join(skillDir, `references/${name}.md`))).toBe(true);
      expect(skill).toContain(`references/${name}.md`);
    },
  );

  it('is named by cs-implementation on one line only', () => {
    const impl = fs
      .readFileSync(
        path.resolve(__dirname, '../../../skills/dotnet/cs-implementation/SKILL.md'),
        'utf8',
      )
      .split('\n');
    const lines = impl.filter((l) => l.includes('dotnet-aspire'));
    expect(lines).toHaveLength(1);
  });
});
