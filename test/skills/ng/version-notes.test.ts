import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const file = path.resolve(
  __dirname,
  '../../../skills/ng/ng-implementation/references/version-notes.md',
);
const text = readFileSync(file, 'utf8');
const section = (heading: string): string =>
  text.split(`\n## ${heading}`)[1]?.split('\n## ')[0] ?? '';

describe('ng-implementation version notes', () => {
  it('is written for Angular 22.3 with the sections of the issue', () => {
    expect(text).toContain('Angular 22.3');
    for (const heading of [
      'File naming',
      'Signals and resources',
      'Signal Forms',
      'Dependency injection',
      'HTTP',
      'Router',
      'Templates and compiler',
      'Angular Aria',
      'Removed APIs',
      'Preview and experimental APIs',
      'Testing',
    ]) {
      expect(section(heading), heading).not.toBe('');
    }
    expect(text).toContain('Derived from Google');
  });
  it('names the Signal Forms gotchas', () => {
    const forms = section('Signal Forms');
    expect(forms).toContain('{ when');
    expect(forms).toMatch(/`min\(\)`\/`max\(\)` take numbers only/);
    expect(forms).toContain('onError');
    for (const api of [
      '[formField]',
      'onInvalid',
      'params',
      'factory',
      'debounce',
      'getError()',
      'reloadValidation',
    ]) {
      expect(forms, api).toContain(api);
    }
  });
  it('names the HTTP, router, compiler and DI APIs', () => {
    expect(section('HTTP')).toContain('withFetch');
    expect(section('HTTP')).toContain('withXhr');
    expect(section('HTTP')).toContain('reportUploadProgress');
    expect(section('Router')).toContain('paramsInheritanceStrategy');
    expect(section('Router')).toContain('currentSnapshot');
    expect(section('Router')).toContain('provideRoutes');
    expect(section('Templates and compiler')).toContain('NG8023');
    expect(section('Dependency injection')).toContain('@Service()');
    expect(section('Dependency injection')).toContain('injectAsync');
    expect(section('Angular Aria')).toContain('@angular/aria/accordion|combobox|grid');
  });
  it('lists the preview and experimental APIs', () => {
    const preview = section('Preview and experimental APIs');
    for (const api of ['@boundary', 'withRouterResources', 'withErrorBoundaries', 'debounced()']) {
      expect(preview, api).toContain(api);
    }
    expect(preview).toContain('WebMCP');
  });
  it('does not call stable APIs experimental', () => {
    expect(text).not.toMatch(/(resource|httpResource|rxResource|Signal Forms)[^\n]*experimental/i);
    expect(text).not.toMatch(
      /experimental[^\n]*(resource\b|httpResource|rxResource|Signal Forms)/i,
    );
  });
  it('carries no version history and no Jest', () => {
    expect(text).not.toMatch(/v20|v21|Jest/);
    expect(section('Testing')).toContain('`ng-test`');
  });
});
