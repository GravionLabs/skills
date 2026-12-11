import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1624: the dotnet-create-solution CI templates run build and test for a merge group; the publishing job never does.
type Job = { if?: string; secrets?: Record<string, string> };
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

  it('ci-library.yml runs its merge-group package job without a secret', () => {
    const jobs = read('ci-library.yml').jobs;
    expect(jobs['merge-group']?.if).toBe("github.event_name == 'merge_group'");
    expect(jobs['merge-group']?.secrets).toBeUndefined();
  });

  it('ci-library.yml keeps the publishing package job off the merge group', () => {
    const jobs = read('ci-library.yml').jobs;
    expect(jobs['package']?.if).toBe("github.event_name != 'merge_group'");
    expect(jobs['package']?.secrets).toBeDefined();
  });
});
