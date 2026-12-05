import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(path.resolve(__dirname, '../../../skills/ng/ng-test/SKILL.md'), 'utf8');

describe('ng-test for Angular 22.3', () => {
  it('names the unit-test builder and Angular 22.3+', () => {
    expect(skill).toContain('Angular 22.3+');
    expect(skill).toContain('@angular/build:unit-test');
  });
  it('proposes ng update for older projects and names the Karma migrations', () => {
    expect(skill).toContain('`ng update`');
    expect(skill).toContain('@schematics/angular:refactor-jasmine-vitest');
    expect(skill).toContain('migrate-karma-to-vitest');
  });
  it('runs tests with ng test --include and names runnerConfig', () => {
    expect(skill).toContain('ng test --include <path>');
    expect(skill).toContain('--filter');
    expect(skill).toContain('--coverage');
    expect(skill).toContain('--browsers chromiumHeadless');
    expect(skill).toContain('runnerConfig');
    expect(skill).not.toContain('npx vitest run');
  });
  it('uses TestBed.tick and getLastFixture, zoneless async and the vitest patch', () => {
    expect(skill).toContain('TestBed.tick()');
    expect(skill).toContain('TestBed.getLastFixture()');
    expect(skill).toContain('await fixture.whenStable()');
    expect(skill).toContain('vi.useFakeTimers()');
    expect(skill).toContain('zone.js/plugins/vitest-patch');
    expect(skill).toContain('rxResource');
  });
  it('tests HTTP with provideHttpClientTesting and HttpTestingController', () => {
    expect(skill).toContain('provideHttpClient()');
    expect(skill).toContain('provideHttpClientTesting()');
    expect(skill).toContain('HttpTestingController');
  });
  it('has no outdated wording', () => {
    expect(skill).not.toMatch(/21|v20|Jest|flushEffects|withFetch/);
  });
  it('stays within 100 lines', () => {
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });
});
