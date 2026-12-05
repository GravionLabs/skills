import { spawnSync } from 'child_process';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

const packages = path.resolve(__dirname, '../../../skills');
const read = (rel: string) => fs.readFileSync(path.join(packages, rel), 'utf-8');
const json = (rel: string) => JSON.parse(read(rel));
const skill = 'ts/setup-oxc-husky';

describe('oxc setup (ADR 0006, #770)', () => {
  it('the formatter template matches the hub conventions', () => {
    expect(json(`${skill}/templates/.oxfmtrc.json.template`)).toMatchObject({
      printWidth: 100,
      tabWidth: 2,
      useTabs: false,
      singleQuote: true,
      semi: true,
      trailingComma: 'all',
      endOfLine: 'lf',
    });
  });

  it('both lint templates are type-aware; Angular loads the angular-eslint JS plugin', () => {
    for (const v of ['plain-ts', 'angular'])
      expect(json(`${skill}/templates/${v}/.oxlintrc.json.template`).options.typeAware).toBe(true);
    const ng = json(`${skill}/templates/angular/.oxlintrc.json.template`);
    expect(ng.jsPlugins).toEqual(['@angular-eslint/eslint-plugin']);
    expect(ng.rules['@angular-eslint/component-max-inline-declarations']).toEqual([
      'error',
      // inline templates up to 3 lines (ADR 0013); the default limits for styles (3) and animations (15) are lifted (#790)
      { template: 3, styles: 1000, animations: 1000 },
    ]);
    expect(ng.ignorePatterns).toContain('lint-probe/**');
  });

  it('ESLint lints inline templates through processInlineTemplates and external ones in .html', () => {
    const cfg = read(`${skill}/templates/angular/eslint.config.mjs`);
    expect(cfg).toContain("files: ['**/*.html']");
    expect(cfg).toContain("files: ['**/*.ts']");
    expect(cfg).toContain('processor: angular.processInlineTemplates');
    expect(cfg).toContain('templateRecommended');
  });

  it('the probe has a 4-line and a 3-line inline template; ESLint lints probe.ts', () => {
    const probe = read(`${skill}/templates/angular/lint-probe/probe.ts`);
    const check = read(`${skill}/templates/angular/lint-probe/check.mjs`);
    const lines = [...probe.matchAll(/template: `([^`]*)`/g)].map((m) => m[1].split('\n').length);
    expect(lines).toHaveLength(2);
    expect(Math.max(...lines)).toBeGreaterThan(3);
    expect(Math.min(...lines)).toBeLessThanOrEqual(3);
    expect(check).toContain("'click-events-have-key-events'");
    expect(check).toContain("'probe.html', 'probe.ts'");
  });

  it('every probe rule is broken in the probe files and expected by the check', () => {
    const check = read(`${skill}/templates/angular/lint-probe/check.mjs`);
    const probe = read(`${skill}/templates/angular/lint-probe/probe.ts`);
    const marked = [...probe.matchAll(/\/\/ probe: ([\w-]+)/g)].map((m) => m[1]);
    expect(marked.length).toBeGreaterThanOrEqual(5);
    for (const rule of marked) expect(check).toContain(`'${rule}'`);
    for (const rule of ['alt-text', 'banana-in-box']) expect(check).toContain(`'${rule}'`);
  });

  it('the script pins the oxc versions exactly and keeps existing configs', () => {
    const s = read(`${skill}/scripts/Setup-Oxc.ps1`);
    expect(s).toMatch(
      /'oxlint' = '\d+\.\d+\.\d+'; 'oxfmt' = '\d+\.\d+\.\d+'; 'oxlint-tsgolint' = '[\d.]+'/,
    );
    expect(s).toContain('--save-exact');
    expect(s).toContain('exists, kept.');
    expect(s).toContain('node lint-probe/check.mjs');
  });

  it.skipIf(spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status !== 0)(
    'Angular: ESLint runs on templates and component files, lint-staged also on *.ts',
    () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxc-ng-'));
      try {
        fs.writeFileSync(path.join(dir, 'package.json'), '{}');
        fs.writeFileSync(path.join(dir, 'angular.json'), '');
        const r = spawnSync(
          'pwsh',
          ['-NoProfile', '-File', path.join(packages, skill, 'scripts/Setup-Oxc.ps1'), '-WhatIf'],
          { cwd: dir, encoding: 'utf8' },
        );
        expect(r.status).toBe(0);
        const p = JSON.parse(r.stdout);
        expect(p.scripts.lint).toContain(
          'eslint --no-error-on-unmatched-pattern "**/*.html" "**/*.ts"',
        );
        expect(p.lintStaged['*.ts'][0]).toBe('eslint --fix --no-error-on-unmatched-pattern');
        expect(p.lintStaged['*.html'][0]).toContain('eslint --fix');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it('the old setup skills are gone and the create-project skills point to setup-oxc-husky', () => {
    expect(fs.existsSync(path.join(packages, 'ts/setup-biome-husky'))).toBe(false);
    expect(fs.existsSync(path.join(packages, 'ts/setup-prettier-eslint-husky'))).toBe(false);
    expect(read('ts/ts-create-project/SKILL.md')).toContain('`setup-oxc-husky`');
    expect(read('ng/ng-create-project/SKILL.md')).toContain('`setup-oxc-husky`');
    expect(read('ng/ng-create-project/scripts/New-AngularProject.ps1')).toContain(
      'setup-oxc-husky/scripts/Setup-Oxc.ps1',
    );
    expect(read('ts/ts-implementation/SKILL.md')).toContain('`setup-oxc-husky`');
    expect(read('ng/ng-implementation/SKILL.md')).toContain('`setup-oxc-husky`');
  });
});

describe('oxc setup: Stylelint for CSS and SCSS (ADR 0008, #922)', () => {
  const script = path.join(packages, skill, 'scripts/Setup-Oxc.ps1');
  const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;
  const plan = (files: string[], args: string[] = []) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxc-sl-'));
    try {
      fs.writeFileSync(path.join(dir, 'package.json'), '{}');
      for (const f of files) fs.writeFileSync(path.join(dir, f), '');
      const r = spawnSync('pwsh', ['-NoProfile', '-File', script, '-WhatIf', ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(r.status).toBe(0);
      return JSON.parse(r.stdout);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const action = (p: { files: { path: string; action: string }[] }) =>
    p.files.find((f) => f.path === 'stylelint.config.mjs')?.action;

  it.skipIf(!hasPwsh)('Angular: packages, config, scripts and lint-staged', () => {
    const p = plan(['angular.json']);
    expect(p.packages).toEqual(
      expect.arrayContaining(['stylelint', 'stylelint-config-standard-scss']),
    );
    expect(action(p)).toBe('create');
    expect(p.scripts['lint:styles']).toContain('stylelint');
    expect(p.scripts.lint).toContain('stylelint');
    expect(p.lintStaged['*.{css,scss}']).toEqual([
      'stylelint --fix --allow-empty-input',
      'oxfmt --no-error-on-unmatched-pattern',
    ]);
  });

  it.skipIf(!hasPwsh)('Angular: an existing config is kept', () => {
    expect(action(plan(['angular.json', 'stylelint.config.mjs']))).toBe('keep');
  });

  it.skipIf(!hasPwsh)('plain TS: no Stylelint without the switch', () => {
    const p = plan([]);
    expect(p.packages).not.toContain('stylelint');
    expect(action(p)).toBeUndefined();
    expect(p.scripts['lint:styles']).toBeUndefined();
    expect(p.lintStaged['*.{css,scss}']).toBeUndefined();
  });

  it.skipIf(!hasPwsh)(
    'plain TS: -Stylelint adds packages, config, scripts; a config is kept',
    () => {
      const p = plan([], ['-Stylelint']);
      expect(p.packages).toEqual(
        expect.arrayContaining(['stylelint', 'stylelint-config-standard-scss']),
      );
      expect(action(p)).toBe('create');
      expect(p.scripts['lint:styles']).toContain('stylelint');
      expect(p.lintStaged['*.{css,scss}'][0]).toContain('stylelint --fix');
      expect(action(plan(['stylelint.config.mjs'], ['-Stylelint']))).toBe('keep');
    },
  );

  it('SKILL.md lists Stylelint and the Biome migration note', () => {
    const md = read(`${skill}/SKILL.md`);
    expect(md).toContain('**Stylelint**');
    expect(md).toContain('From Biome: CSS rules move to Stylelint');
    expect(md.split('\n').length).toBeLessThanOrEqual(100);
  });
});
