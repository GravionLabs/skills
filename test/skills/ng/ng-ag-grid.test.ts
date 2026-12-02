import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-ag-grid');
const files = [
  path.join(dir, 'SKILL.md'),
  ...readdirSync(path.join(dir, 'references'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => path.join(dir, 'references', name)),
];
const sources = files.map((file) => ({
  file: path.relative(dir, file),
  text: readFileSync(file, 'utf8'),
}));
const all = sources.map((source) => source.text).join('\n');

const inlineTemplates = (text: string): string[] =>
  [...text.matchAll(/template:\s*`([^`]*)`/g)].map((match) => match[1] ?? '');

describe('ng-ag-grid samples follow the ng-implementation conventions', () => {
  it('sets no standalone: true (standalone is the default)', () => {
    for (const source of sources) {
      expect(source.text, source.file).not.toContain('standalone: true');
    }
  });

  it('queries the grid with signal viewChild, not @ViewChild', () => {
    for (const source of sources) {
      expect(source.text, source.file).not.toContain('@ViewChild');
    }
    expect(all).toContain("viewChild.required<AgGridAngular<Product>>('grid')");
    expect(all).toContain("viewChild.required<AgGridAngular>('myGrid')");
  });

  it('keeps every inline template up to 3 lines (ADR 0019)', () => {
    const templates = sources.flatMap((source) =>
      inlineTemplates(source.text).map((template) => ({ file: source.file, template })),
    );
    expect(templates.length).toBeGreaterThan(0);
    for (const { file, template } of templates) {
      expect(template.split('\n').length, file).toBeLessThanOrEqual(3);
    }
  });

  it('keeps the cell renderer a decorated component', () => {
    expect(all).toContain('@Component({');
    expect(all).toContain('export class StatusCellRenderer implements ICellRendererAngularComp');
  });
});
