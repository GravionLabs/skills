import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = path.resolve(__dirname, '../../../skills/ng/ng-create-project');
const script = readFileSync(path.join(dir, 'scripts/New-AngularProject.ps1'), 'utf8');
const skill = readFileSync(path.join(dir, 'SKILL.md'), 'utf8');

describe('ng-create-project script', () => {
  it('has no --skip-tests default, no vitest.config.ts copy and no tsconfig.json overwrite', () => {
    expect(script).not.toMatch(/'--skip-tests'\s+#/);
    expect(script).toContain("if ($SkipVitest) { $ngArgs += '--skip-tests' }");
    expect(script).not.toContain('vitest.config.ts');
    expect(script).not.toContain('vitest.setup.ts');
    expect(script).not.toMatch(/Copy-Item[^\n]*tsconfig\.json/);
    expect(script).not.toContain('vitest run');
  });
  it('pins the CLI to @angular/cli@^22.3 and passes --ai-config none', () => {
    expect(script).toContain("'@angular/cli@^22.3'");
    expect(script).toContain("'--ai-config', 'none'");
  });
  it('adds missing strict options to the CLI tsconfig.json instead of replacing it', () => {
    expect(script).toContain('noImplicitOverride');
    expect(script).toContain('PSObject.Properties[$name]');
  });
});

describe('ng-create-project skill', () => {
  it('names Angular 22.3+, ng test and agents-md as next step', () => {
    expect(skill).toContain('Angular 22.3+');
    expect(skill).toContain('`@angular/cli`** ≥ 22.3');
    expect(skill).toContain('`ng test`');
    expect(skill).toContain('`agents-md`');
    expect(skill).toContain('references/mcp.md');
    expect(skill).not.toMatch(/21|jsdom|Karma/);
  });
  it('lists exactly the files of templates/ in the table', () => {
    const files = readdirSync(path.join(dir, 'templates')).sort();
    expect(files).toEqual(['.nvmrc', 'package.json']);
    for (const f of files) expect(skill).toContain(`templates/${f}`);
    for (const gone of ['tsconfig.json', 'vitest.config.ts', 'vitest.setup.ts']) {
      expect(existsSync(path.join(dir, 'templates', gone))).toBe(false);
      expect(skill).not.toContain(`templates/${gone}`);
    }
  });
  it('stays within 100 lines', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
