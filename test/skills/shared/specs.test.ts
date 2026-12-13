import * as fs from 'fs';
import * as path from 'path';

const skillDir = path.resolve(__dirname, '../../../skills/shared/implementation');
const read = (p: string) => fs.readFileSync(path.join(skillDir, p), 'utf-8');

describe('spec rules of implementation', () => {
  const ref = read('references/specs.md');

  it('states the rules', () => {
    expect(ref).toContain('governance.specMap');
    expect(ref).toContain('same commit');
    expect(ref).toContain('refactorings, tests, internal renames');
    expect(ref).toContain('<specDir>/<name>.md');
    expect(ref).toContain('`<folder>/**`');
    expect(ref).toContain('`specMode` does not change what implementation does');
  });

  it('has the exact note wording, also in the runner contract', () => {
    const note = 'no spec change needed: <spec file> — <reason>';
    expect(ref).toContain(note);
    expect(read('references/runner-contract.md')).toContain(note);
  });

  it('template has the seven sections', () => {
    const t = read('templates/spec.md');
    expect(t).toMatch(/^# <Service> spec \(<stack>\)/);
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
  const scenarios = read('references/spec-scenarios.md');
  const example = scenarios.split('```markdown\n')[1].split('```')[0];
  const template = read('templates/capability-spec.md');

  it.each([
    ['the example of the reference', example],
    ['the template', template],
  ])('%s is one requirement with one scenario', (_name, md) => {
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

  it('the reference defines the headings and line keywords', () => {
    const inline = [...scenarios.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
    expect(inline).toEqual(
      expect.arrayContaining([
        '# <Capability>',
        '## Purpose',
        '## Requirements',
        '### Requirement: <name>',
        '#### Scenario: <name>',
        '- GIVEN <state>',
        '- WHEN <trigger>',
        '- THEN <observable outcome>',
        '- AND <more outcome>',
      ]),
    );
  });

  it('the capability spec links resolve', () => {
    const links = [...ref.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    expect(links).toEqual(['spec-scenarios.md', '../templates/capability-spec.md']);
    for (const l of links) expect(fs.existsSync(path.join(skillDir, 'references', l))).toBe(true);
  });

  it('SKILL.md links the reference and stays within 100 lines', () => {
    const s = read('SKILL.md');
    expect(s).toContain('references/specs.md');
    expect(s.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });
});
