import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1624: the ts-create-project CI template runs build and test for a merge group; the publish job never does.
type Job = { if?: string; secrets?: Record<string, string> };
const file = path.resolve(
  __dirname,
  '../../../skills/ts/ts-create-project/templates/.github/workflows/ci.yml',
);
const workflow = parse(readFileSync(file, 'utf8')) as {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
};

describe('ts-create-project CI template merge group', () => {
  it('has the merge_group trigger', () => {
    expect(workflow.on).toHaveProperty('merge_group');
  });

  it('runs the build-and-test job for a merge group and no job with a secret', () => {
    const merged = Object.values(workflow.jobs).filter((job) => job.if?.includes("'merge_group'"));
    expect(merged.length).toBe(1);
    for (const job of merged) {
      expect(job.secrets).toBeUndefined();
    }
  });

  it('keeps the publishing job on push only', () => {
    expect(workflow.jobs['build']?.if).toBe("github.event_name == 'push'");
  });
});
