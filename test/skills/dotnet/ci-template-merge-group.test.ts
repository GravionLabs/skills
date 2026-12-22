import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1624: the dotnet-create-solution CI templates run build and test for a merge group; the publishing job never does.
// #1948: pull requests get least permissions; the publishing job grants all that nuget-package.yml requests.
type Job = {
  if?: string;
  uses?: string;
  secrets?: Record<string, string>;
  permissions?: Record<string, 'read' | 'write'>;
  steps?: { uses?: string; with?: Record<string, unknown> }[];
};
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> };
const templates = path.resolve(
  __dirname,
  '../../../skills/dotnet/dotnet-create-solution/templates/.github/workflows',
);
const read = (name: string) => parse(readFileSync(path.join(templates, name), 'utf8')) as Workflow;

describe('dotnet-create-solution CI templates merge group', () => {
  it.each(['ci-app.yml', 'ci-library.yml'])('%s has the merge_group trigger', (name) => {
    expect(read(name).on).toHaveProperty('merge_group');
  });

  it('ci-app.yml builds and tests for a merge group without a secret (no job has one)', () => {
    const jobs = Object.values(read('ci-app.yml').jobs);
    expect(jobs.some((job) => job.secrets)).toBe(false);
  });

  it('ci-library.yml checks pull requests and the merge queue without a secret or write access', () => {
    const check = read('ci-library.yml').jobs['check'];
    expect(check?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
    );
    expect(check?.secrets).toBeUndefined();
    expect(check?.permissions).toEqual({ contents: 'read', checks: 'write' });
    // No step input that could carry a token (`feed-token`, `api-key`).
    expect(check?.steps?.flatMap((step) => Object.keys(step.with ?? {}))).toEqual([
      'test-project',
      'version',
      'files',
    ]);
  });

  it('ci-library.yml builds, tests, packs and verifies the package with actions of GravionLabs/ci', () => {
    const steps = read('ci-library.yml').jobs['check']?.steps ?? [];
    expect(steps.map((step) => step.uses)).toEqual([
      'GravionLabs/ci/dotnet/build@v1',
      'GravionLabs/ci/dotnet/test@v1',
      'GravionLabs/ci/dotnet/nuget/pack@v1',
      'GravionLabs/ci/dotnet/nuget/verify-package@v1',
    ]);
  });

  it('ci-library.yml verifies the same package files in both jobs', () => {
    const jobs = read('ci-library.yml').jobs as Record<
      string,
      Job & { with?: Record<string, string> }
    >;
    expect(jobs['check']?.steps?.at(-1)?.with?.['files']).toBe(
      jobs['package']?.with?.['verify-package-files'],
    );
  });

  it('ci-library.yml runs the publishing job only on push and manual runs', () => {
    const workflow = read('ci-library.yml');
    expect(workflow.jobs['package']?.if).toBe(
      "github.event_name == 'push' || github.event_name == 'workflow_dispatch'",
    );
    expect((workflow.on['push'] as { branches: string[] }).branches).toEqual(['main']);
  });

  // nuget-package.yml@v1 of GravionLabs/ci: the permissions its jobs request and its required secret.
  it('ci-library.yml grants every permission and passes the required secret of nuget-package.yml', () => {
    const requested = {
      'build-test-pack': { contents: 'read', checks: 'write', 'pull-requests': 'write' },
      release: { contents: 'write', issues: 'write', 'pull-requests': 'read' },
    };
    const callers = Object.values(read('ci-library.yml').jobs).filter((job) =>
      job.uses?.includes('/nuget-package.yml@'),
    );
    expect(callers.length).toBeGreaterThan(0);
    for (const caller of callers) {
      for (const [scope, level] of Object.values(requested).flatMap((job) => Object.entries(job))) {
        expect(level === 'read' ? ['read', 'write'] : ['write'], scope).toContain(
          caller.permissions?.[scope],
        );
      }
      // The job `publish` inherits the permissions of its caller.
      expect(caller.permissions?.['packages']).toBe('write');
      expect(Object.keys(caller.secrets ?? {})).toContain('publish-api-key');
    }
  });
});
