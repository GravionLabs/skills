import * as fs from 'fs';
import * as path from 'path';

const skillDir = path.resolve(__dirname, '../../../skills/shared/implementation');
const read = (p: string) => fs.readFileSync(path.join(skillDir, p), 'utf-8');

describe('spec rules of implementation', () => {
  const ref = read('references/specs.md');

  it('template has the seven sections', () => {
    const t = read('templates/spec.md');
    const h = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(h).toEqual([
      'Owner',
      'Responsibilities',
      'API',
      'Authentication',
      'Logging',
      'Configuration',
      'Open questions',
    ]);
  });

  const headings = (md: string) => [...md.matchAll(/^#{1,4} .+$/gm)].map((m) => m[0]);
  const keywords = (md: string) => [...md.matchAll(/^- (GIVEN|WHEN|THEN|AND) /gm)].map((m) => m[1]);
  const template = read('templates/capability-spec.md');

  it.each([['the template', template]])('%s is one requirement with one scenario', (_name, md) => {
    const shape = headings(md).map((h) => h.replace(/^# .*/, '#').replace(/: .*/, ''));
    expect(shape).toEqual([
      '#',
      '## Purpose',
      '## Requirements',
      '### Requirement',
      '#### Scenario',
    ]);
    expect(keywords(md)).toEqual(['GIVEN', 'WHEN', 'THEN', 'AND']);
  });

  it('the links of the spec rules resolve', () => {
    const links = [...ref.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(fs.existsSync(path.join(skillDir, 'references', l))).toBe(true);
  });

  it('SKILL.md names only files that exist and stays within 100 lines', () => {
    const s = read('SKILL.md');
    const named = s.match(/(?<!\/)(references|templates|scripts|schema)\/[\w./-]+\.\w+/g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((f) => !fs.existsSync(path.join(skillDir, f)))).toEqual([]);
    expect(s.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });
});
