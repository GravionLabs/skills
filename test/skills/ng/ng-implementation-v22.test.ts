import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(
  path.resolve(__dirname, '../../../skills/ng/ng-implementation/SKILL.md'),
  'utf8',
);
const section = (name: string): string =>
  new RegExp(`^## ${name}$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(skill)?.[1] ?? '';

describe('ng-implementation for Angular 22.3', () => {
  it('names Angular 22.3+ in the description and keeps no old version', () => {
    expect(skill).toMatch(/^description: 'Angular 22\.3\+ implementation and review rules/m);
    expect(skill).not.toMatch(/21|v20|Angular 20/);
  });

  it('keeps SKILL.md within 100 lines', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
  });

  it('reports a project below 22.3 without fallback rules', () => {
    expect(section('Before writing code')).toMatch(
      /Below 22\.3: report it and propose the upgrade/,
    );
  });

  it('replaces the OnPush rule by Eager/Default without a reason', () => {
    const rules = section('Review rules');
    expect(rules).toContain('🟡 `ChangeDetectionStrategy.Eager` or `Default` without a reason');
    expect(rules).not.toMatch(/^- `OnPush`/m);
    expect(section('Conventions')).toMatch(/No explicit `changeDetection`/);
  });

  it('prefers @Service() and keeps existing providedIn root services', () => {
    const conventions = section('Conventions');
    expect(conventions).toContain('`@Service()`');
    expect(conventions).toContain("`@Injectable({ providedIn: 'root' })` stay");
  });

  it('bans withFetch(), HostBinding, ngClass and removed APIs in review', () => {
    const rules = section('Review rules');
    expect(section('Conventions')).toMatch(/`provideHttpClient\(\)` without `withFetch\(\)`/);
    expect(section('Conventions')).toContain('`host` object');
    expect(rules).toMatch(
      /🟡 `withFetch\(\)`, `@HostBinding`\/`@HostListener`, `ngClass`\/`ngStyle`/,
    );
    expect(rules).toMatch(/`ComponentFactoryResolver`, `createNgModuleRef`, `provideRoutes`/);
  });

  it('makes Signal Forms the default for new forms', () => {
    const conventions = section('Conventions');
    expect(conventions).toMatch(
      /Forms: Signal Forms .* for new forms; Reactive Forms stay in existing code/,
    );
    expect(conventions).not.toMatch(/Reactive Forms by default/);
    const notes = readFileSync(
      path.resolve(__dirname, '../../../skills/ng/ng-implementation/references/version-notes.md'),
      'utf8',
    );
    expect(notes).not.toMatch(/Signal Forms \(opt-in/);
  });

  it('allows inline templates of at most 3 lines', () => {
    const line = section('Conventions')
      .split('\n')
      .find((l) => l.startsWith('- Templates:'));
    expect(line).toContain('an inline `template:` of at most 3 lines is allowed');
    expect(line).toContain('`templateUrl`');
    expect(line).toContain('ADR 0019');
  });

  it('names the upgrade prerequisites and the generators in the version notes', () => {
    const notes = readFileSync(
      path.resolve(__dirname, '../../../skills/ng/ng-implementation/references/version-notes.md'),
      'utf8',
    );
    const upgrades = notes.split('\n## Upgrades')[1]?.split('\n## ')[0] ?? '';
    expect(upgrades).toContain('ng update @angular/core @angular/cli');
    expect(upgrades).toContain('TypeScript 6.0');
    for (const g of [
      'control-flow',
      'service',
      'ngclass-to-class',
      'self-closing-tags-migration',
    ]) {
      expect(upgrades).toContain(`\`${g}\``);
    }
  });

  it('covers both library builders', () => {
    const libs = section('Libraries');
    expect(libs).toContain('@angular/build:library');
    expect(libs).toContain('`src/public-api.ts`');
    expect(libs).toContain('@angular/build:ng-packagr');
    expect(libs).toContain('lib.entryFile');
    expect(libs).toContain('ng build <lib>');
  });

  it('drops the v20 history from File naming', () => {
    expect(section('File naming')).not.toMatch(/eight settings/);
  });
});
