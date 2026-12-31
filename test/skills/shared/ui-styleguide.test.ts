import * as fs from 'fs';
import * as path from 'path';
import { expectSkillHelp } from '../../helpers/skill-help';

const dir = path.resolve(__dirname, '../../../skills/shared/ui-styleguide');
const read = (p: string): string => fs.readFileSync(path.join(dir, p), 'utf8');
const lineCount = (s: string): number => s.trimEnd().split(/\r?\n/).length;

const SECTIONS = [
  'Tokens',
  'Color',
  'Typography',
  'Radius and elevation',
  'Components',
  'UX rules',
  'Cross-platform',
  'When this guide is silent',
];
const DEEP_DIVES = ['color.md', 'components.md', 'ux-rules.md', 'ux-review-rubric.md'];

const hasSection = (text: string, level: string, heading: string): boolean =>
  text.split(/\r?\n/).includes(`${level} ${heading}`);

describe('ui-styleguide', () => {
  it('SKILL.md is at most 100 lines', () => {
    expect(lineCount(read('SKILL.md'))).toBeLessThanOrEqual(100);
  });

  it('follows the help convention', () => {
    expectSkillHelp(dir);
  });

  it.each([
    ['references/sync.md', ['Input', 'Base guide', 'Checks', 'Output', 'Approval']],
    ['references/audit.md', ['Input', 'Rubric', 'Per view', 'Ranking', 'Drafts']],
    ['references/extends.md', ['Input', 'Steps', 'Check']],
    ['references/fill.md', ['Steps', 'Check']],
  ])('ships %s with its sections', (file, sections) => {
    const text = read(file);
    for (const s of sections) expect(hasSection(text, '##', s), s).toBe(true);
  });

  it('ships the core template and the deep-dive templates', () => {
    for (const f of ['STYLEGUIDE.md', ...DEEP_DIVES.map((d) => `styleguide/${d}`)]) {
      expect(fs.existsSync(path.join(dir, 'templates', f)), f).toBe(true);
    }
  });

  describe('templates/STYLEGUIDE.md', () => {
    const core = read('templates/STYLEGUIDE.md');

    it('is at most 100 lines', () => {
      expect(lineCount(core)).toBeLessThanOrEqual(100);
    });

    it.each(SECTIONS)('has the section %s', (s) => {
      expect(core).toMatch(new RegExp(`^## ${s}$`, 'm'));
    });

    it.each(DEEP_DIVES)('links %s with a reading condition', (d) => {
      expect(core).toMatch(
        new RegExp(`^- Read \\[styleguide/${d}\\]\\(styleguide/${d}\\) when `, 'm'),
      );
    });
  });

  it('ux-review-rubric.md prescribes the five output headings in a fixed order', () => {
    const rubric = read('templates/styleguide/ux-review-rubric.md');
    const headings = [
      'Top fixes',
      'Friction notes',
      'Suggested changes',
      'Keyboard and speed check',
      'Follow-up states (loading, empty, error, partial)',
    ];
    const positions = headings.map((h) =>
      rubric.search(new RegExp(`^### ${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm')),
    );
    expect(positions.every((i) => i >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('ux-rules.md has the field and dialog anatomy', () => {
    const rules = read('templates/styleguide/ux-rules.md');
    for (const h of ['Field anatomy', 'Dialog anatomy'])
      expect(hasSection(rules, '###', h), h).toBe(true);
  });

  it('components.md has the form and dialog rows and the button hierarchy', () => {
    const components = read('templates/styleguide/components.md');
    for (const row of ['FormField', 'InputGroup', 'DialogFooter']) {
      expect(components).toMatch(new RegExp(`^\\| \`<${row}>\` +\\|`, 'm'));
    }
    expect(hasSection(components, '##', 'Button hierarchy')).toBe(true);
    for (const v of ['primary', 'secondary', 'quiet / toolbar', 'icon-only', 'link', 'danger']) {
      expect(components).toMatch(new RegExp(`^\\| ${v} +\\|`, 'm'));
    }
  });

  it('STYLEGUIDE.extends.md starts with Extends: and has ## Deviations, without the core sections', () => {
    const t = read('templates/STYLEGUIDE.extends.md');
    expect(t.startsWith('Extends: <path')).toBe(true);
    expect(hasSection(t, '##', 'Deviations')).toBe(true);
    expect(lineCount(t)).toBeLessThanOrEqual(100);
    for (const s of SECTIONS) expect(hasSection(t, '##', s), s).toBe(false);
  });
});
